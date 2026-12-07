using System.Text.Json.Nodes;
using System.Text.RegularExpressions;

public sealed partial class CatalogService
{
    internal static string LocaleKey(JsonObject item)
    {
        var meta = item["metadata"] ?? item;
        string kind = S(item, "kind") == "tv" ? "tv" : "movie";
        string id = First(meta["tmdb_id"], S(meta, "provider") == "tmdb" ? meta["key"] : null);
        return Numeric(id) ? $"title-locale:ru:{kind}:{id}" : "";
    }

    internal static string? Russian(params string[] names) => names.FirstOrDefault(s =>
        Regex.IsMatch(s, "[а-яё]", RegexOptions.IgnoreCase | RegexOptions.CultureInvariant) &&
        !Regex.IsMatch(s, "[іїєґў]", RegexOptions.IgnoreCase | RegexOptions.CultureInvariant));

    internal async Task<string?> RussianName(JsonObject item, CancellationToken ct)
    {
        var meta = item["metadata"] ?? item;
        var local = Russian(S(item, "russian_title"), S(item, "title"), S(meta, "russian_title"), S(meta, "original_title"), S(item, "original"));
        if (local != null) return local;
        string cacheKey = LocaleKey(item);
        if (cacheKey == "") return null;
        var saved = db.Cached(cacheKey) as JsonObject;
        if (saved != null && (S(saved, "name") != "" || Now - db.Stamp(cacheKey) < 30 * 86400)) return saved["name"]?.ToString();
        if (string.IsNullOrEmpty(vault.Get("tmdb"))) return null;
        var parts = cacheKey.Split(':');
        try
        {
            var raw = await Request("tmdb", $"/{parts[2]}/{parts[3]}", "language=ru-RU", ct);
            var name = Russian(S(raw, "title"), S(raw, "name"));
            db.Cache(cacheKey, Obj(new { name }));
            return name;
        }
        catch (Exception ex) when (!ct.IsCancellationRequested && CatalogFailure(ex))
        {
            return null;
        }
    }

    // Fill only missing translated names. The separate cache leaves saved title details and watch history intact.
    public async Task<JsonObject> FillRussianNames(IEnumerable<JsonObject> media, CancellationToken ct)
    {
        var names = new JsonObject();
        foreach (var item in media.DistinctBy(LocaleKey))
        {
            ct.ThrowIfCancellationRequested();
            var key = LocaleKey(item);
            if (key != "" && await RussianName(item, ct) is { Length: > 0 } name)
                names[key["title-locale:ru:".Length..]] = name;
            if (retryAt.GetValueOrDefault("tmdb") > Now) break;
        }
        return names;
    }
}
