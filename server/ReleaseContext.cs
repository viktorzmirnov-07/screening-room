using System.Text.Json.Nodes;
using System.Text.RegularExpressions;
using static FeatureJson;

public sealed class ReleaseContext
{
    private readonly Dictionary<long, JsonObject> reports = [];
    private readonly Dictionary<string, List<JsonObject>> dates = [];
    private readonly string today = Today;

    public ReleaseContext(RoomDb library)
    {
        using var db = library.Open();
        foreach (var scope in new[] { "library", "all" })
        {
            using var cmd = Command(db, null, "SELECT body FROM cache WHERE key GLOB $p ORDER BY timestamp DESC,rowid DESC LIMIT 1", ("$p", $"calendar:v2:{scope}:*"));
            if (cmd.ExecuteScalar() is not string raw) continue;
            foreach (var row in Rows(JsonNode.Parse(raw)?["releases"]).Where(r => string.CompareOrdinal(S(r, "date"), today) >= 0))
            {
                var item = Obj(new { date = S(row, "date"), label = First(S(row, "type"), "Release"), source = row["source"], episodes = row["episodes"] ?? new JsonArray() });
                if (N(row, "id") is long id) Add("library:" + id, item);
                if (S(row, "key") != "" && S(row, "provider") != "") Add(Key(row, First(S(row, "kind"), "movie")), item);
            }
        }
        using var get = Command(db, null, "SELECT key,body FROM cache WHERE key GLOB 'release-research:*'");
        using var reader = get.ExecuteReader();
        while (reader.Read()) if (long.TryParse(reader.GetString(0).Split(':')[^1], out var id) && JsonNode.Parse(reader.GetString(1)) is JsonObject report) reports[id] = report;
    }
    private static string Key(JsonNode meta, string kind) => S(meta, "provider") + ":" + kind + ":" + S(meta, "key");
    private void Add(string key, JsonObject item)
    {
        if (!dates.TryGetValue(key, out var list)) dates[key] = list = [];
        if (!list.Any(x => S(x, "date") == S(item, "date"))) list.Add(item);
    }
    public JsonObject? Updates(JsonObject entry, JsonObject meta, bool compact = false)
    {
        var kind = First(S(entry, "kind"), S(meta, "kind")) == "tv" ? "tv" : "movie";
        var id = N(entry, "library_id") ?? N(entry, "id");
        var keys = new[] { id is null ? "" : "library:" + id, Key(meta, kind), "tmdb:" + kind + ":" + S(meta, "tmdb_id") };
        var upcoming = keys.Where(dates.ContainsKey).SelectMany(k => dates[k]).DistinctBy(x => S(x, "date"))
            .OrderBy(x => S(x, "date"), StringComparer.Ordinal).Take(4).ToList();
        var film = S(meta, "release_date");
        if (upcoming.Count == 0 && kind == "movie" && ExactDate(film) && string.CompareOrdinal(film, today) >= 0)
            upcoming.Add(Obj(new { date = film, label = "Film release", source = meta["source"] }));
        var report = id is long value ? reports.GetValueOrDefault(value) : null;
        if (!compact) return Obj(new { upcoming, research = report });
        foreach (var release in Rows(report?["releases"]))
        {
            var day = S(release, "date");
            var source = Rows(release["sources"]).FirstOrDefault();
            if (source is not null && ExactDate(day) && string.CompareOrdinal(day, today) >= 0 &&
                (upcoming.Count == 0 || string.CompareOrdinal(day, S(upcoming[0], "date")) < 0))
                upcoming.Insert(0, Obj(new { date = day, label = First(S(release, "event"), "Release"), source = source["url"] }));
        }
        if (upcoming.Count != 0) return upcoming[0];
        var link = Rows(report?["sources"]).FirstOrDefault();
        if (link is null) return null;
        return S(report, "status") switch
        {
            "announced" => Obj(new { date = "TBA", label = "Announced", source = link["url"] }),
            "ended" => Obj(new { date = "", label = "Series ended", source = link["url"] }),
            _ => null
        };
    }
    private static bool ExactDate(string s) => Regex.IsMatch(s, @"^\d{4}-\d\d-\d\d$");
}
