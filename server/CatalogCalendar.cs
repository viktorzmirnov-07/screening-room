using System.Globalization;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using System.Text.Json.Nodes;

public sealed partial class CatalogService
{
    readonly object calendarLock = new();
    readonly Dictionary<string, Task> calendars = [];
    static bool Between(string date, string start, string end) => string.CompareOrdinal(start, date) <= 0 && string.CompareOrdinal(date, end) <= 0;
    internal JsonObject Calendar(string scope, bool force)
    {
        if (scope is not ("all" or "library"))
            throw new BadHttpRequestException("Unknown release feed.");
        string start = Today, end = DateOnly.ParseExact(start, "yyyy-MM-dd", CultureInfo.InvariantCulture).AddYears(1).ToString("yyyy-MM-dd", CultureInfo.InvariantCulture);
        var region = db.Cached("region") is JsonValue v ? S(v) : "UA";
        var all = db.Entries();
        var entries = (scope == "library" ? all.Where(x => S(x, "status") is not ("watchlist" or "dropped")) : all).ToList();
        var movies = !string.IsNullOrEmpty(vault.Get("tmdb"));
        string fingerprint = "";
        if (scope == "library")
        {
            var ids = entries.OrderBy(e => N(e["id"])).Select(e => "[" + string.Join(", ", new[] { e["id"], e["metadata"]?["key"], e["metadata"]?["updated"] }.Select(n => n?.ToJsonString() ?? "null")) + "]");
            fingerprint = Convert.ToHexString(SHA256.HashData(Encoding.UTF8.GetBytes("[" + string.Join(", ", ids) + "]")))[..16].ToLowerInvariant();
        }

        var prefix = $"calendar:v2:{scope}:{start}:{region}:{movies}:{fingerprint}";
        var key = prefix + ":" + end;
        var saved = Saved(key);
        long stamp = db.Stamp(key);
        bool stale = saved == null || Now - stamp >= (N(saved["errors"]) > 0 ? 600 : 43200);
        if (saved == null)
        {
            saved = Saved(prefix);
            if (saved == null)
            {
                using var conn = db.Open();
                using var cmd = conn.CreateCommand();
                cmd.CommandText = "SELECT body FROM cache WHERE key GLOB $k ORDER BY timestamp DESC,rowid DESC LIMIT 1";
                cmd.Parameters.AddWithValue("$k", $"calendar:v2:{scope}:*:{region}:*");
                if (cmd.ExecuteScalar() is string raw && JsonNode.Parse(raw) is JsonObject previous)
                {
                    var tracked = entries.Select(e => N(e["id"])).ToHashSet();
                    previous["releases"] = Arr(Rows(previous["releases"]).Where(x => Between(S(x, "date"), start, end) && (scope != "library" || tracked.Contains(N(x["id"])))));
                    saved = previous;
                }
            }
        }

        if (saved != null && N(saved["media_version"]) != 1)
        {
            var previousRows = Rows(saved["releases"]).ToList();
            var missingScheduleArt = scope == "all" && previousRows.Any(r => S(r, "type") != "Film" && !r.ContainsKey("poster"));
            AttachArtwork(previousRows, entries);
            if (missingScheduleArt) stale = true;
            else
            {
                saved["media_version"] = 1;
                if (stamp > 0) db.Cache(key, saved, stamp);
            }
        }
        bool active;
        lock (calendarLock)
        {
            foreach (var old in calendars.Where(x => x.Value.IsCompleted).Select(x => x.Key).ToList())
                calendars.Remove(old);
            if ((stale || force) && !calendars.ContainsKey(key))
                calendars[key] = Task.Run(async () =>
                {
                    var data = await RefreshCalendar(entries, scope, region, start, end, movies, force);
                    if (data["releases"] is JsonArray { Count: 0 } && N(data["errors"]) > 0 && saved?["releases"] is JsonArray fallback)
                        data["releases"] = fallback.DeepClone();
                    db.Cache(key, data);
                });
            active = calendars.TryGetValue(key, out var task) && !task.IsCompleted;
        }

        return Obj(new { data = saved, through = end, active });
    }

    static JsonObject TvRelease(JsonObject meta, JsonObject ep, JsonObject? entry = null)
    {
        var p = Obj(new { title = meta["title"], date = ep["date"], detail = ep["name"], kind = "tv", provider = meta["provider"], key = meta["key"], year = meta["year"], season = ep["season"], poster = meta["poster"], poster_original = meta["poster_original"], episode = ep["number"], type = N(ep["number"]) == 1 ? "Season premiere" : "Episode", source = ep["source"], feed = S(meta, "provider") == "tvmaze" ? "TVmaze" : "TMDB" });
        if (entry != null)
        {
            p["id"] = entry["id"]?.DeepClone();
            p["rezka_url"] = RezkaApi.Link(entry);
        }

        return p;
    }

    async Task<JsonArray> CalendarEpisodes(JsonObject m, int? season, bool force)
    {
        string provider = S(m, "provider"), id = S(m, "key"), key = provider == "tvmaze" ? EpisodeKey(m, null) : $"calendar-season:{id}:{season}";
        var saved = db.Cached(key) as JsonArray;
        var stamp = db.Stamp(key);
        if (provider == "tmdb" && season != null && db.Stamp(EpisodeKey(m, season)) > stamp)
        {
            saved = db.Cached(EpisodeKey(m, season)) as JsonArray;
            stamp = db.Stamp(EpisodeKey(m, season));
        }

        if (saved != null && !force && Now - stamp < 43200)
            return saved;
        try
        {
            var raw = provider == "tvmaze" ? await Request(provider, $"/shows/{id}/episodes") : (await Request(provider, $"/tv/{id}/season/{season}"))["episodes"];
            var list = Arr(Rows(raw).Select(x => Episode(x, provider, S(m, "source"))));
            db.Cache(key, list);
            return list;
        }
        catch (Exception ex) when (CatalogFailure(ex) && saved != null)
        {
            return saved;
        }
    }

    async Task<List<JsonObject>> Scheduled(JsonObject m, string start, string end, bool force)
    {
        if (S(m, "provider") == "tvmaze")
            return Rows(await CalendarEpisodes(m, null, force)).ToList();
        string key = S(m, "key"), cache = "calendar-tv:" + key;
        var fresh = Saved(cache);
        if (fresh == null || force || Now - db.Stamp(cache) >= 43200)
        {
            var raw = (await Request("tmdb", $"/tv/{key}", "language=en-US")).AsObject();
            fresh = Obj(new { provider = "tmdb", key, source = m["source"], seasons = Rows(raw["seasons"]).Select(x => N(x["season_number"])), season_premieres = Rows(raw["seasons"]).Where(x => N(x["season_number"]) > 0).Select(x => new { season = x["season_number"], number = 1, date = x["air_date"], name = "", source = $"{m["source"]}/season/{x["season_number"]}" }) });
            if (raw["next_episode_to_air"] is JsonObject next)
                fresh["next"] = Episode(next, "tmdb", S(m, "source"));
            db.Cache(cache, fresh);
        }

        var list = Rows(fresh["season_premieres"]).Where(x => Between(S(x, "date"), start, end)).ToList();
        if (fresh["next"] is JsonObject following && Between(S(following, "date"), start, end))
            list.Add(following);
        var numbers = list.Select(x => N(x["season"])).Distinct().ToArray();
        var episodes = list.GroupBy(x => (N(x["season"]), N(x["number"]))).ToDictionary(g => g.Key, g => g.First());
        foreach (var season in numbers)
            foreach (var item in Rows(await CalendarEpisodes(fresh, season, force)))
                if (S(item, "date") != "")
                    episodes[(N(item["season"]), N(item["number"]))] = item;
        return episodes.Values.ToList();
    }

    async Task<JsonArray> GlobalTv(string start, string end, bool force)
    {
        string cache = $"global-tv-premieres:{start}:{end}";
        var saved = db.Cached(cache) as JsonArray;
        if (!force && saved != null && Now - db.Stamp(cache) < 86400 && Rows(saved).All(x => x.ContainsKey("poster")))
            return saved;
        try
        {
            var schedule = Rows(await Request("tvmaze", "/schedule/full"));
            var releases = new List<JsonObject>();
            foreach (var group in schedule.Where(x => x["_embedded"]?["show"] is JsonObject && Between(S(x, "airdate"), start, end)).GroupBy(x => (S(x["_embedded"]?["show"], "id"), S(x, "airdate"))).Where(g => g.Any(x => N(x["number"]) == 1)))
            {
                var m = Tv(group.First()["_embedded"]!["show"]!.AsObject());
                releases.AddRange(group.Select(x => TvRelease(m, Episode(x, "tvmaze", S(m, "source")))));
            }

            var list = Arr(releases);
            db.Cache(cache, list);
            return list;
        }
        catch (Exception ex) when (CatalogFailure(ex) && saved != null)
        {
            return saved;
        }
    }

    async Task<JsonArray> GlobalMovies(string region, string start, string end, bool force)
    {
        string cache = $"films:{region}:{start}:{end}";
        var saved = db.Cached(cache) as JsonArray;
        if (!force && saved != null && Now - db.Stamp(cache) < 43200)
            return saved;
        try
        {
            var movies = new Dictionary<string, JsonObject>();
            var last = DateOnly.Parse(end);
            for (var first = DateOnly.Parse(start); first <= last; first = first.AddDays(92))
            {
                var until = first.AddDays(91) > last ? last : first.AddDays(91);
                string field = region == "" ? "primary_release_date" : "release_date";
                string query = $"language=en-US&include_adult=false&include_video=false&sort_by=popularity.desc&with_release_type=2%7C3%7C4&{field}.gte={first:yyyy-MM-dd}&{field}.lte={until:yyyy-MM-dd}" + (region == "" ? "" : "&region=" + Uri.EscapeDataString(region));
                var raw = await Request("tmdb", "/discover/movie", query);
                foreach (var item in Rows(raw["results"]))
                    movies[S(item, "id")] = Tmdb(item, "movie");
            }

            var results = new List<JsonObject>();
            foreach (var m in movies.Values)
            {
                string date = S(m, "release_date");
                if (region != "")
                {
                    string ck = "film-region-dates:" + S(m, "key");
                    var dates = Saved(ck);
                    if (dates == null || force || Now - db.Stamp(ck) >= 172800)
                        try
                        {
                            dates = (await Request("tmdb", $"/movie/{m["key"]}/release_dates")).AsObject();
                            db.Cache(ck, dates);
                        }
                        catch (Exception ex) when (CatalogFailure(ex))
                        {
                            if (dates == null)
                                continue;
                        }

                    var country = Rows(dates!["results"]).FirstOrDefault(x => S(x, "iso_3166_1") == region);
                    date = Rows(country?["release_dates"]).Where(x => N(x["type"]) is 2 or 3 or 4 && S(x, "release_date").Length >= 10).Select(x => S(x, "release_date")[..10]).Where(x => Between(x, start, end)).Order().FirstOrDefault() ?? "";
                }

                if (!Between(date, start, end))
                    continue;
                m["date"] = date;
                m["type"] = "Film";
                m["feed"] = "TMDB";
                results.Add(m);
            }

            var result = Arr(results);
            db.Cache(cache, result);
            return result;
        }
        catch (Exception ex) when (CatalogFailure(ex) && saved != null)
        {
            return saved;
        }
    }

    async Task<JsonObject> RefreshCalendar(List<JsonObject> entries, string scope, string region, string start, string end, bool movies, bool force)
    {
        int errors = 0;
        var raw = new List<JsonObject>();
        if (scope == "library")
        {
            foreach (var e in entries)
            {
                var m = e["metadata"] as JsonObject ?? new();
                if (S(e, "kind") == "tv")
                {
                    if (S(m, "provider") == "" || Progress.Production(m).State == "ended")
                        continue;
                    List<JsonObject> episodes;
                    try
                    {
                        episodes = await Scheduled(m, start, end, force);
                    }
                    catch (Exception ex) when (CatalogFailure(ex))
                    {
                        errors++;
                        episodes = Rows(m["season_premieres"]).Concat(m["next"] is JsonObject n ? [n] : []).ToList();
                    }

                    raw.AddRange(episodes.Where(x => Between(S(x, "date"), start, end)).Select(x => TvRelease(m, x, e)));
                }
                else if (Between(S(m, "release_date"), start, end))
                {
                    var p = m.DeepClone().AsObject();
                    p["id"] = e["id"]?.DeepClone();
                    p["title"] = First(m["title"], e["title"]);
                    p["type"] = "Film";
                    p["date"] = m["release_date"]?.DeepClone();
                    p["feed"] = "TMDB";
                    p["rezka_url"] = RezkaApi.Link(e);
                    raw.Add(p);
                }
            }
        }
        else
        {
            try
            {
                raw.AddRange(Rows(await GlobalTv(start, end, force)));
            }
            catch (Exception ex) when (CatalogFailure(ex))
            {
                errors++;
            }

            if (movies)
                try
                {
                    raw.AddRange(Rows(await GlobalMovies(region, start, end, force)));
                }
                catch (Exception ex) when (CatalogFailure(ex))
                {
                    errors++;
                }
        }

        var grouped = raw.Where(x => S(x, "type") == "Film").ToList();
        foreach (var day in raw.Where(x => S(x, "type") != "Film").GroupBy(x => (First(x["id"], S(x, "provider") + ":" + S(x, "key")), S(x, "date"))))
        {
            var items = day.OrderBy(x => N(x["season"])).ThenBy(x => N(x["episode"])).DistinctBy(x => (N(x["season"]), N(x["episode"]), x["episode"] == null ? S(x, "detail") : "")).ToList();
            var p = items[0].DeepClone().AsObject();
            p["type"] = items.Any(x => S(x, "type") == "Season premiere") ? "Season premiere" : "Episode";
            p["types"] = Arr(items.Select(x => S(x, "type")).Distinct());
            p["episodes"] = Arr(items.Select(x => new { season = x["season"], number = x["episode"], name = x["detail"] }));
            grouped.Add(p);
        }

        AttachArtwork(grouped, entries);
        return Obj(new { releases = grouped.OrderBy(x => S(x, "date")).ThenBy(x => S(x, "title")), media_version = 1, errors, scope, through = end, region, movies_enabled = movies, updated = Now });
    }

    static void AttachArtwork(IEnumerable<JsonObject> releases, IEnumerable<JsonObject> entries)
    {
        foreach (var p in releases)
        {
            var kind = Nonempty(S(p, "kind")) ?? (S(p, "type") == "Film" ? "movie" : "tv");
            p["kind"] = kind;
            var e = entries.FirstOrDefault(x => p["id"] != null && N(x["id"]) == N(p["id"]) || S(p, "key") != "" && S(x["metadata"], "provider") == S(p, "provider") && S(x, "kind") == kind && S(x["metadata"], "key") == S(p, "key"));
            if (e?["metadata"] is JsonObject m)
            {
                foreach (var field in new[] { "provider", "key", "year" })
                    if (p[field] == null) p[field] = m[field]?.DeepClone();
                if (p["year"] == null) p["year"] = e["year"]?.DeepClone();
                if (S(m, "poster") != "")
                {
                    p["poster"] = m["poster"]!.DeepClone();
                    p["poster_original"] = m["poster_original"]?.DeepClone();
                }
            }

            var poster = S(p, "poster");
            if (S(p, "poster_original") == "" && poster != "")
                p["poster_original"] = poster.StartsWith("https://image.tmdb.org/t/p/") ? Image("/" + poster.Split('/')[^1], "original") : poster;
        }

    }
}
