using System.Collections.Concurrent;
using System.Globalization;
using System.Net;
using System.Net.Http.Headers;
using System.Text;
using System.Text.Json;
using System.Text.Json.Nodes;
using System.Text.RegularExpressions;

public sealed partial class CatalogService
{
    readonly RoomDb db;
    readonly Vault vault;
    readonly IHttpClientFactory clients;
    readonly ConcurrentDictionary<string, Lazy<Task<JsonNode>>> pending = new();
    readonly Dictionary<string, long> nextRequest = new()
    {
        ["tmdb"] = 0,
        ["tvmaze"] = 0
    };
    readonly Dictionary<string, SemaphoreSlim> gates = new()
    {
        ["tmdb"] = new(1),
        ["tvmaze"] = new(1)
    };
    readonly ConcurrentDictionary<string, long> retryAt = new();
    public CatalogService(RoomDb db, Vault vault, IHttpClientFactory clients)
    {
        this.db = db;
        this.vault = vault;
        this.clients = clients;
    }

    internal static JsonObject Obj(object value) => JsonSerializer.SerializeToNode(value)!.AsObject();
    internal static JsonArray Arr<T>(IEnumerable<T> values) => JsonSerializer.SerializeToNode(values)!.AsArray();
    internal static IEnumerable<JsonObject> Rows(JsonNode? node) => node is JsonArray a ? a.OfType<JsonObject>() : [];
    internal static string S(JsonNode? n) => n?.ToString() ?? "";
    internal static string S(JsonNode? n, string key) => n is JsonObject o ? S(o[key]) : "";
    internal static int N(JsonNode? n) => int.TryParse(S(n), out int i) ? i : 0;
    internal static bool B(JsonNode? n) => bool.TryParse(S(n), out bool b) && b;
    internal static long Now => DateTimeOffset.UtcNow.ToUnixTimeSeconds();
    internal static string Today => DateTime.Now.ToString("yyyy-MM-dd", CultureInfo.InvariantCulture);

    internal static string Norm(string text) => FeatureJson.Norm(text);
    static string PersonName(string name) => Norm(string.Concat(name.Normalize(NormalizationForm.FormKD)
        .Where(c => CharUnicodeInfo.GetUnicodeCategory(c) != UnicodeCategory.NonSpacingMark)));
    static bool Numeric(string key) => Regex.IsMatch(key, @"^[0-9]{1,12}$");
    static void Validate(string provider, string kind, string key)
    {
        if (!Numeric(key) || provider is not ("tmdb" or "tvmaze") || kind is not ("movie" or "tv") || provider == "tvmaze" && kind != "tv")
            throw new BadHttpRequestException("Unknown catalog title.", 404);
    }

    static string? Image(JsonNode? path, string size) => S(path).StartsWith('/') ? $"https://image.tmdb.org/t/p/{size}{path}" : null;
    static string? Nonempty(string s) => s.Length > 0 ? s : null;
    static int? Year(JsonNode? date) => S(date).Length >= 4 && int.TryParse(S(date)[..4], out int y) ? y : null;
    static string First(params JsonNode?[] values) => values.Select(S).FirstOrDefault(x => x.Length > 0) ?? "";
    static string Plain(JsonNode? n) => WebUtility.HtmlDecode(Regex.Replace(S(n), "<[^>]*>", " ")).Trim();
    internal static string Source(string provider, string kind, string key) => provider == "tmdb" ? $"https://www.themoviedb.org/{kind}/{key}" : $"https://www.tvmaze.com/shows/{key}";
    JsonObject? Saved(string key) => db.Cached(key) as JsonObject;
    async Task<JsonNode> Request(string provider, string path, string query = "", CancellationToken ct = default)
    {
        var identity = provider + path + "?" + query;
        var lazy = pending.GetOrAdd(identity, _ => new Lazy<Task<JsonNode>>(() => Fetch(provider, path, query)));
        var task = lazy.Value;
        _ = task.ContinueWith(_ => pending.TryRemove(new KeyValuePair<string, Lazy<Task<JsonNode>>>(identity, lazy)), CancellationToken.None, TaskContinuationOptions.ExecuteSynchronously, TaskScheduler.Default);
        return (await task.WaitAsync(ct)).DeepClone();
    }

    async Task<JsonNode> Fetch(string provider, string path, string query)
    {
        var token = provider == "tmdb" ? vault.Get("tmdb") : null;
        if (provider == "tmdb" && string.IsNullOrWhiteSpace(token))
            throw new BadHttpRequestException("Connect TMDB in Settings.", 503);
        var gate = gates[provider];
        await gate.WaitAsync();
        try
        {
            if (retryAt.GetValueOrDefault(provider) > Now)
                throw new HttpRequestException("Catalog provider requested a pause.", null, HttpStatusCode.TooManyRequests);
            var delay = nextRequest[provider] - Environment.TickCount64;
            if (delay > 0)
                await Task.Delay((int)delay);
            if (retryAt.GetValueOrDefault(provider) > Now)
                throw new HttpRequestException("Catalog provider requested a pause.", null, HttpStatusCode.TooManyRequests);
            nextRequest[provider] = Environment.TickCount64 + (provider == "tmdb" ? 170 : 560);
        }
        finally
        {
            gate.Release();
        }

        var url = (provider == "tmdb" ? "https://api.themoviedb.org/3" : "https://api.tvmaze.com") + path;
        if (token is not null && !token.Contains('.'))
            query += (query == "" ? "" : "&") + "api_key=" + Uri.EscapeDataString(token);
        using var req = new HttpRequestMessage(HttpMethod.Get, url + (query == "" ? "" : "?" + query));
        if (token?.Contains('.') == true)
            req.Headers.Authorization = new AuthenticationHeaderValue("Bearer", token);
        using var client = clients.CreateClient();
        using var response = await client.SendAsync(req, HttpCompletionOption.ResponseHeadersRead);
        if ((int)response.StatusCode == 429)
        {
            var retry = response.Headers.RetryAfter;
            retryAt[provider] = Math.Max(Now + 1, retry?.Date?.ToUnixTimeSeconds() ?? Now + (long)(retry?.Delta?.TotalSeconds ?? 30));
        }

        if (!response.IsSuccessStatusCode)
            throw new HttpRequestException($"{provider} returned HTTP {(int)response.StatusCode}.", null, response.StatusCode);
        await using var stream = await response.Content.ReadAsStreamAsync();
        return await JsonNode.ParseAsync(stream) ?? throw new HttpRequestException("Empty catalog response.");
    }

    static JsonObject Tmdb(JsonObject raw, string kind)
    {
        var date = raw[kind == "tv" ? "first_air_date" : "release_date"];
        var key = S(raw, "id");
        return Obj(new { provider = "tmdb", key, tmdb_id = key, kind, title = First(raw["title"], raw["name"]), original_title = First(raw["original_title"], raw["original_name"]), year = Year(date), release_date = date, poster = Image(raw["poster_path"], "w500"), backdrop = Image(raw["backdrop_path"], "w1280"), summary = raw["overview"], genres = Rows(raw["genres"]).Select(g => S(g, "name")), source = Source("tmdb", kind, key), status = raw["status"], runtime = raw["runtime"] ?? (raw["episode_run_time"] as JsonArray)?.FirstOrDefault(), community = N(raw["vote_count"]) > 0 && double.TryParse(S(raw, "vote_average"), CultureInfo.InvariantCulture, out double score) ? (double?)Math.Round(score, 1) : null });
    }

    static JsonObject Tv(JsonObject raw)
    {
        var channel = raw["network"] ?? raw["webChannel"];
        return Obj(new { provider = "tvmaze", key = S(raw, "id"), kind = "tv", title = raw["name"], year = Year(raw["premiered"]), release_date = raw["premiered"], poster = raw["image"]?["medium"], poster_original = raw["image"]?["original"], summary = Plain(raw["summary"]), genres = raw["genres"] ?? new JsonArray(), source = raw["url"], runtime = raw["averageRuntime"] ?? raw["runtime"], status = raw["status"], community = raw["rating"]?["average"], network = channel?["name"], format = raw["type"], imdb_id = raw["externals"]?["imdb"], countries = new[] { channel?["country"]?["code"] }.OfType<JsonNode>() });
    }

    static JsonObject Credit(JsonNode raw, string provider, string? role = null) => Obj(new { provider, key = S(raw, "id"), name = raw["name"], role, photo = provider == "tmdb" ? Image(raw["profile_path"], "w185") : Nonempty(S(raw["image"], "medium")), photo_original = raw["image"]?["original"] });
    public async Task<JsonArray> SearchTitles(string query, CancellationToken ct = default)
    {
        string provider = string.IsNullOrWhiteSpace(vault.Get("tmdb")) ? "tvmaze" : "tmdb";
        string cacheKey = $"title-search:{provider}:" + Regex.Replace(query.Trim().ToLowerInvariant(), @"\s+", " ");
        if (db.Cached(cacheKey) is JsonArray saved && Now - db.Stamp(cacheKey) < 86400)
            return saved;
        var found = provider == "tmdb" ? await SearchTmdb(query, "all", null, ct) : await SearchTv(query, ct);
        var result = Arr(found.Take(12).Select(x => new { provider = x["provider"], key = x["key"], kind = x["kind"], title = x["title"], original_title = x["original_title"], year = x["year"], poster = x["poster"], poster_original = x["poster_original"] }));
        db.Cache(cacheKey, result);
        return result;
    }

    async Task<List<JsonObject>> SearchTmdb(string query, string kind, int? year, CancellationToken ct = default)
    {
        string path = kind == "all" ? "multi" : kind == "tv" ? "tv" : "movie";
        var language = kind != "all" && Regex.IsMatch(query, @"[а-яё]", RegexOptions.IgnoreCase) ? "ru-RU" : "en-US";
        var raw = await Request("tmdb", "/search/" + path, "language=" + language + "&include_adult=false&query=" + Uri.EscapeDataString(query) + (year > 0 ? $"&{(kind == "tv" ? "first_air_date_year" : "year")}={year}" : ""), ct);
        return Rows(raw["results"]).Where(x => !B(x["adult"]) && (path != "multi" || S(x, "media_type") is "tv" or "movie")).Select(x => Tmdb(x, path == "multi" ? S(x, "media_type") : path)).ToList();
    }

    async Task<List<JsonObject>> SearchTv(string query, CancellationToken ct) => Rows(await Request("tvmaze", "/search/shows", "q=" + Uri.EscapeDataString(query), ct)).Select(x => Tv(x["show"]!.AsObject())).Take(16).ToList();
    internal async Task<JsonArray> Search(string query, string kind, int? year, CancellationToken ct)
    {
        if (kind == "all")
            return await SearchTitles(query, ct);
        var key = $"format-search:{kind}:{year}:{Norm(query)}";
        if (db.Cached(key) is JsonArray cached && Now - db.Stamp(key) < 86400)
            return cached;
        var titles = kind == "tv" ? await SearchTv(query, ct) : await SearchTmdb(query, kind, year, ct);
        if (kind == "tv" && year > 0 && titles.Any(x => N(x["year"]) == year))
            titles = titles.Where(x => N(x["year"]) == year).ToList();
        else if (kind == "tv" && vault.Get("tmdb") is not null)
            titles.AddRange(await SearchTmdb(query, kind, year, ct));
        var result = Arr(titles.DistinctBy(x => (Norm(S(x, "title")), N(x["year"]))).Take(16));
        db.Cache(key, result);
        return result;
    }

    static JsonObject? TrailerCandidate(JsonNode? videos)
    {
        var v = Rows(videos).Where(x => S(x, "site") == "YouTube" && S(x, "type") is "Trailer" or "Teaser" && Regex.IsMatch(S(x, "key"), @"^[\w-]{11}$", RegexOptions.ECMAScript)).OrderByDescending(x => S(x, "type") == "Trailer").ThenByDescending(x => B(x["official"])).ThenBy(x => Regex.IsMatch(S(x, "name"), @"\b(season|series) ([2-9]|\d{2,})\b|\bfinal season\b", RegexOptions.IgnoreCase)).ThenByDescending(x => S(x, "iso_639_1") == "en").ThenByDescending(x => S(x, "name").Contains("official trailer", StringComparison.OrdinalIgnoreCase)).FirstOrDefault();
        return v == null ? null : Obj(new { site = "YouTube", key = v["key"], name = v["name"] ?? v["type"], type = v["type"] });
    }

    async Task<JsonObject> LoadTmdb(string kind, string key, CancellationToken ct)
    {
        var raw = (await Request("tmdb", $"/{kind}/{key}", "language=en-US&append_to_response=credits,external_ids,videos,translations", ct)).AsObject();
        var m = Tmdb(raw, kind);
        var translation = Rows(raw["translations"]?["translations"]).FirstOrDefault(t => S(t, "iso_639_1") == "ru");
        if (Russian(S(translation?["data"], "title"), S(translation?["data"], "name")) is string name)
        {
            m["russian_title"] = name;
            db.Cache(LocaleKey(m), Obj(new { name }));
        }
        var credits = raw["credits"];
        m["trailer"] = TrailerCandidate(raw["videos"]?["results"]);
        m["cast"] = Arr(Rows(credits?["cast"]).Select(x => Credit(x, "tmdb", S(x, "character"))));
        m["directors"] = Arr(Rows(credits?["crew"]).Where(x => S(x, "job") is "Director" or "Series Director" or "Co-Director" or "Episode Director").DistinctBy(x => S(x, "id")).Select(x => Credit(x, "tmdb", "Director")));
        m["creators"] = Arr(Rows(raw["created_by"]).Select(x => Credit(x, "tmdb", "Creator")));
        m["network"] = string.Join(", ", Rows(raw["networks"]).Select(x => S(x, "name")));
        m["seasons"] = Arr(Rows(raw["seasons"]).Select(x => N(x["season_number"])).Where(n => n >= 0));
        if (kind == "tv")
            m["season_premieres"] = Arr(Rows(raw["seasons"]).Where(x => N(x["season_number"]) > 0 && S(x, "air_date") != "").Select(x => new { season = x["season_number"], number = 1, date = x["air_date"], name = "", source = $"{m["source"]}/season/{x["season_number"]}" }));
        m["countries"] = raw["origin_country"]?.DeepClone() ?? Arr(Rows(raw["production_countries"]).Select(x => x["iso_3166_1"]));
        m["tagline"] = raw["tagline"]?.DeepClone();
        m["imdb_id"] = (raw["imdb_id"] ?? raw["external_ids"]?["imdb_id"])?.DeepClone();
        if (raw["belongs_to_collection"] is JsonObject c)
            m["collection"] = Obj(new { key = S(c, "id"), name = c["name"] });
        if (raw["next_episode_to_air"] is JsonObject next)
            m["next"] = Episode(next, "tmdb", S(m, "source"));
        m["updated"] = Now;
        m["detail_version"] = 3;
        return m;
    }

    public Task<JsonObject> PublicMetadata(string provider, string kind, string key, bool force = false, CancellationToken ct = default)
        => Metadata(provider, kind, key, force, null, ct);

    async Task<JsonObject> Metadata(string provider, string kind, string key, bool force, JsonObject? previous, CancellationToken ct)
    {
        Validate(provider, kind, key);
        var cacheKey = $"public:{provider}:{kind}:{key}";
        var saved = Saved(cacheKey);
        if (saved != null && !force && N(saved["detail_version"]) > 0)
            return saved;
        try
        {
            var meta = provider == "tmdb" ? await LoadTmdb(kind, key, ct) : await LoadTv(key, previous?["tmdb_id"] != null ? previous : saved, ct);
            db.Cache(cacheKey, meta);
            return meta;
        }
        catch (Exception ex) when (CatalogFailure(ex) && !force && saved != null && !ct.IsCancellationRequested)
        {
            return saved;
        }
    }

    async Task<JsonObject> LoadTv(string key, JsonObject? old, CancellationToken ct)
    {
        var raw = (await Request("tvmaze", $"/shows/{key}", "embed[]=cast&embed[]=nextepisode", ct)).AsObject();
        var m = Tv(raw);
        var embedded = raw["_embedded"];
        m["cast"] = Arr(Rows(embedded?["cast"]).Where(x => x["person"] != null).Select(x => Credit(x["person"]!, "tvmaze", S(x["character"], "name"))));
        if (embedded?["nextepisode"] is JsonObject next)
            m["next"] = Episode(next, "tvmaze", S(m, "source"));
        string id = S(old, "tmdb_id");
        if (Numeric(id)) m["tmdb_id"] = id;
        if (vault.Get("tmdb") != null)
        {
            if (id == "" && Regex.IsMatch(S(m, "imdb_id"), @"^tt\d{5,12}$"))
            {
                var found = await Request("tmdb", "/find/" + S(m, "imdb_id"), "external_source=imdb_id", ct);
                if (found["tv_results"] is JsonArray { Count: 1 } a)
                    id = S(a[0], "id");
            }

            if (Numeric(id))
            {
                var rich = await LoadTmdb("tv", id, ct);
                foreach (var field in "tmdb_id imdb_id summary genres poster backdrop tagline countries creators directors cast network runtime russian_title".Split(' '))
                    if (rich[field] is JsonNode n && S(n) != "" && !(n is JsonArray { Count: 0 }))
                        m[field] = n.DeepClone();
                if (rich["poster"] != null)
                    m.Remove("poster_original");
                m["detail_status"] = rich["status"]?.DeepClone();
                m["tmdb_source"] = rich["source"]?.DeepClone();
                m["trailer"] = rich["trailer"]?.DeepClone();
            }
        }

        if (m["directors"] is not JsonArray { Count: > 0 })
        {
            var crew = await Request("tvmaze", $"/shows/{key}/crew", "", ct);
            m["directors"] = Arr(Rows(crew).Where(x => S(x, "type").Contains("director", StringComparison.OrdinalIgnoreCase)).Select(x => Credit(x["person"]!, "tvmaze", "Director")));
            if (m["creators"] is not JsonArray { Count: > 0 })
                m["creators"] = Arr(Rows(crew).Where(x => S(x, "type") == "Creator").Select(x => Credit(x["person"]!, "tvmaze", "Creator")));
        }

        m["updated"] = Now;
        m["detail_version"] = 3;
        return m;
    }
}
