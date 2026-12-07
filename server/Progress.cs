using System.Text.Json.Nodes;
using static CatalogService;

internal static class Progress
{
    internal static (string State, string Source) Production(JsonObject meta)
    {
        var provider = S(meta, "provider");
        foreach (var (value, source) in new[]
        {
            (S(meta, "rezka_status"), "Rezka"),
            (S(meta, "detail_status"), "TMDB"),
            (S(meta, "status"), provider == "tmdb" ? "TMDB" : "TVmaze")
        }

        )
        {
            var label = value.Trim().ToLowerInvariant();
            if (label is "ended" or "canceled" or "cancelled" or "finished" || new[]
            {
                "заверш",
                "проект заверш",
                "закрыт",
                "отмен"
            }.Any(label.StartsWith))
                return ("ended", source);
            if (label is "running" or "returning series" or "in production" or "in development" or "planned" or "ongoing" || new[]
            {
                "выходит",
                "продолжа",
                "проект продолжа",
                "в производстве",
                "идёт",
                "идет"
            }.Any(label.StartsWith))
                return ("continuing", source);
        }

        return ("unknown", "");
    }

    internal static bool Watched(JsonObject entry, JsonObject item, string state)
    {
        int season = N(item["season"]), number = N(item["number"]), lastSeason = N(entry["season"]), lastNum = N(entry["episode"]);
        if (number <= 0)
            return false;
        if (season < lastSeason || season == lastSeason && number <= lastNum)
            return true;
        string chosen = S(entry, "status_date");
        if (S(entry, "status") != "watched" || chosen == "" && lastNum != 0)
            return false;
        string date = S(item, "date");
        string limit = chosen != "" ? chosen : S(entry, "watched_on") != "" ? S(entry, "watched_on") : Today;
        return date != "" ? string.CompareOrdinal(date, limit) <= 0 : chosen != "" && state == "ended";
    }

    internal static JsonObject Report(JsonObject entry, JsonObject meta, IEnumerable<JsonObject> episodes, bool partial)
    {
        var (state, source) = Production(meta);
        int total = 0, seen = 0, remaining = 0, seasonsLeft = 0, undated = 0;
        var stats = new JsonArray();
        JsonObject? upcoming = null, next = null;
        foreach (var season in episodes.Where(x => N(x["season"]) > 0 && N(x["number"]) > 0).OrderBy(x => N(x["season"])).ThenBy(x => N(x["number"])).GroupBy(x => N(x["season"])))
        {
            int a = 0, b = 0, c = 0, d = 0;
            foreach (var ep in season.DistinctBy(x => N(x["number"])))
            {
                string date = S(ep, "date");
                if (Watched(entry, ep, state))
                    a++;
                else if (string.CompareOrdinal(date, Today) > 0)
                {
                    c++;
                    if (upcoming == null || string.CompareOrdinal(date, S(upcoming, "date")) < 0)
                        upcoming = ep;
                }
                else if (date != "" || state == "ended")
                {
                    b++;
                    next ??= ep;
                }
                else
                    d++;
            }

            stats.Add(Obj(new { season = season.Key, seen = a, remaining = b, upcoming = c, undated = d, total = a + b + c + d }));
            total += a + b + c + d;
            seen += a;
            remaining += b;
            undated += d;
            if (b > 0)
                seasonsLeft++;
        }

        if (upcoming == null && meta["next"] is JsonObject future && string.CompareOrdinal(S(future, "date"), Today) > 0)
            upcoming = future;
        return Obj(new { state, provider = S(meta, "provider") == "tmdb" ? "TMDB" : S(meta, "provider") == "tvmaze" ? "TVmaze" : null, partial, seasons = stats, known = total, seen, remaining, seasons_left = seasonsLeft, upcoming, next_to_watch = next, undated, status_source = source });
    }

    internal static string Card(JsonObject entry, JsonObject? report = null)
    {
        string status = S(entry, "status");
        if (status is "watched" or "paused" or "dropped" or "watchlist" || S(entry, "kind") != "tv" || S(entry, "status_date") != "")
            return status switch
            {
                "watched" => "finished",
                "logged" => "unconfirmed",
                _ => status
            };
        if (N(report?["remaining"]) > 0)
            return "watching";
        if (N(report?["known"]) > 0 && N(report?["seen"]) > 0 && !B(report?["partial"]) && N(report?["undated"]) == 0)
            return S(report, "state") == "ended" && report?["upcoming"] == null ? "finished" : "caught-up";
        return status == "watching" ? "watching" : "unconfirmed";
    }
}

public sealed partial class CatalogService
{
    static JsonObject Episode(JsonObject raw, string provider, string source)
    {
        bool tv = provider == "tvmaze";
        var season = raw[tv ? "season" : "season_number"];
        var number = raw[tv ? "number" : "episode_number"];
        return Obj(new { name = raw["name"], season, number, date = raw[tv ? "airdate" : "air_date"], source = tv ? S(raw, "url") : $"{source}/season/{season}/episode/{number}", runtime = raw["runtime"] });
    }

    static List<int?> Seasons(JsonObject m) => S(m, "provider") switch
    {
        "tvmaze" => [null],
        "tmdb" => (m["seasons"] as JsonArray ?? []).Select(n => (int?)N(n)).Where(n => n > 0).ToList(),
        _ => []
    };
    static string EpisodeKey(JsonObject m, int? season) => $"episodes:{m["provider"]}:{m["key"]}:{season?.ToString() ?? "None"}";
    internal async Task<JsonArray> Episodes(JsonObject m, int? season, bool force = false, CancellationToken ct = default)
    {
        string provider = S(m, "provider"), key = S(m, "key");
        if (!Numeric(key) || provider == "tmdb" && (season == null || !(m["seasons"] as JsonArray ?? []).Any(x => N(x) == season)))
            return [];
        if (provider == "tvmaze")
            season = null;
        string cache = EpisodeKey(m, season);
        var saved = db.Cached(cache) as JsonArray;
        if (!force && saved != null && db.Stamp(cache) >= N(m["updated"]))
            return saved;
        try
        {
            var raw = provider == "tmdb" ? (await Request(provider, $"/tv/{key}/season/{season}", "", ct))["episodes"] : await Request(provider, $"/shows/{key}/episodes", "", ct);
            var result = Arr(Rows(raw).Select(x => Episode(x, provider, S(m, "source"))));
            db.Cache(cache, result);
            return result;
        }
        catch (HttpRequestException) when (saved != null)
        {
            return saved;
        }
    }

    internal static void Decorate(RoomDb db, List<JsonObject> entries)
    {
        using var conn = db.Open();
        using var select = conn.CreateCommand();
        select.CommandText = "SELECT key,body FROM cache WHERE key GLOB 'episodes:*' OR key GLOB 'rezka:*' OR key GLOB 'rezka-attempt:*' OR key GLOB 'title-locale:ru:*'";
        using var reader = select.ExecuteReader();
        var bodies = new Dictionary<string, string>();
        while (reader.Read())
            bodies[reader.GetString(0)] = reader.GetString(1);
        foreach (var entry in entries)
        {
            string link = RezkaApi.Link(entry) ?? "";
            entry["rezka_link"] = link;
            JsonObject meta = entry["metadata"] as JsonObject ?? new();
            if (bodies.TryGetValue("rezka:" + link, out var snapshot))
                meta = Merge(meta, JsonNode.Parse(snapshot) as JsonObject);
            var localized = Russian(S(entry, "title"), S(meta, "russian_title"), S(meta, "original_title"), S(entry, "original"));
            if (localized == null && bodies.TryGetValue(LocaleKey(entry), out var language))
                localized = Russian(S(JsonNode.Parse(language), "name"));
            if (localized != null) entry["russian_title"] = localized;
            JsonObject? report = null;
            if (S(entry, "kind") == "tv")
            {
                entry["series_status"] = Progress.Production(meta).State;
                if (S(entry, "status") is "logged" or "watching" && S(entry, "status_date") == "")
                {
                    var seasons = Seasons(meta);
                    var episodes = new List<JsonObject>();
                    bool partial = false;
                    foreach (var s in seasons)
                        if (bodies.TryGetValue(EpisodeKey(meta, s), out var body))
                            episodes.AddRange(Rows(JsonNode.Parse(body)));
                        else
                            partial = true;
                    report = Progress.Report(entry, meta, episodes, partial);
                }
            }

            entry["card_status"] = Progress.Card(entry, report);
            if (entry["metadata"] is JsonObject summary)
                foreach (var field in new[]
                {
                    "cast",
                    "directors",
                    "creators",
                    "summary"
                }

                )
                    summary.Remove(field);
        }
    }

    static JsonObject Merge(JsonObject metadata, JsonObject? snapshot)
    {
        var m = metadata.DeepClone().AsObject();
        if (snapshot?["data"] is not JsonObject info)
            return m;
        if (Russian(S(info, "title")) is string name) m["russian_title"] = name;
        var fields = new JsonArray();
        foreach (var key in "poster original_title runtime tagline summary genres imdb_id".Split(' '))
            if (info[key] is JsonNode n && S(n) != "" && !(n is JsonArray { Count: 0 }))
            {
                if (key == "poster" && S(m, key) != S(n))
                    m.Remove("poster_original");
                m[key] = n.DeepClone();
                fields.Add(key);
            }

        m["rezka_fields"] = fields;
        foreach (var key in "country release status cast directors".Split(' '))
            if (info[key] is JsonNode n && S(n) != "")
                m["rezka_" + key] = n.DeepClone();
        return m;
    }
}
