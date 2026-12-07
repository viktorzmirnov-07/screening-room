using System.Text.Json.Nodes;
using System.Text.RegularExpressions;
using static CatalogService;

public static class CatalogApi
{
    public static void DecorateState(RoomDb db, List<JsonObject> entries) => Decorate(db, entries);
    public static void Map(WebApplication app)
    {
        app.MapPost("/api/titles/russian-titles", (RoomDb db, CatalogService catalog, CancellationToken ct) =>
        {
            var entries = db.Entries();
            DecorateState(db, entries);
            return catalog.FillRussianNames(entries.Where(e => S(e, "russian_title") == ""), ct);
        });
        app.MapGet("/api/search", async (HttpRequest r, CatalogService catalog, CancellationToken ct) =>
        {
            var q = r.Query["q"].ToString().Trim();
            var kind = r.Query["kind"].FirstOrDefault() ?? "tv";
            var year = r.Query["year"].ToString();
            if (q.Length is < 2 or > 150 || kind is not ("all" or "tv" or "movie" or "other") || year != "" && !Regex.IsMatch(year, @"^\d{4}$"))
                throw new BadHttpRequestException("Enter a title, format and optional four-digit year.");
            return await catalog.Search(q, kind, int.TryParse(year, out var n) ? n : null, ct);
        });
        app.MapGet("/api/people-search", (HttpRequest r, CatalogService c, CancellationToken ct) => c.PeopleSearch(r.Query["q"].ToString().Trim(), r.Query["source"] == "tmdb", ct));
        app.MapGet("/api/people/{provider}/{key}", (string provider, string key, HttpRequest r, CatalogService c, CancellationToken ct) => c.PersonView(provider, key, r.Query["refresh"] == "1", ct));
        app.MapGet("/api/franchises/{group}/{key}", (string group, string key, HttpRequest r, CatalogService c, CancellationToken ct) => c.Franchise(group, key, r.Query["title_id"].ToString(), r.Query["refresh"] == "1", ct));
        app.MapGet("/api/genres/{key}", (string key, CatalogService c) => c.Genre(key));
        app.MapGet("/api/catalog/{provider}/{kind}/{key}", (string provider, string kind, string key, HttpRequest r, CatalogService c, CancellationToken ct) => c.PublicTitle(provider, kind, key, r.Query["refresh"] == "1", ct));
        app.MapGet("/api/titles/{id:long}", (long id, CatalogService c, CancellationToken ct) => c.Title(id, false, ct));
        app.MapPost("/api/titles/{id:long}/refresh", (long id, CatalogService c, CancellationToken ct) => c.Title(id, true, ct));
        app.MapGet("/api/titles/{id:long}/episodes", async (long id, int? season, CatalogService c, CancellationToken ct) =>
        {
            var entry = c.Require(id);
            var meta = entry["metadata"] as JsonObject ?? new();
            var episodes = S(entry, "kind") == "tv" ? await c.Episodes(meta, season, ct: ct) : new JsonArray();
            var state = Progress.Production(meta).State;
            foreach (var item in Rows(episodes))
                item["watched"] = Progress.Watched(entry, item, state);
            return episodes;
        });
        app.MapGet("/api/titles/{id:long}/trailer", (long id, HttpRequest r, CatalogService c, CancellationToken ct) => c.Trailer(c.Require(id), r.Query["open"] == "youtube", ct));
        app.MapGet("/api/catalog/{provider}/{kind}/{key}/trailer", async (string provider, string kind, string key, HttpRequest r, CatalogService c, CancellationToken ct) =>
        {
            var entry = c.SavedTitle(provider, kind, key) ?? await c.PublicEntry(provider, kind, key, false, ct);
            return await c.Trailer(entry, r.Query["open"] == "youtube", ct);
        });
        app.MapMethods("/api/enrich", ["GET", "POST"], (HttpRequest r, CatalogService c) => c.Enrich(HttpMethods.IsPost(r.Method)));
        app.MapMethods("/api/calendar", ["GET", "POST"], (HttpRequest r, CatalogService c) => c.Calendar(r.Query["scope"].FirstOrDefault() ?? "library", HttpMethods.IsPost(r.Method)));
        app.MapGet("/media/{size}/{name}", (string size, string name, HttpContext context, CatalogService c) => c.Artwork(size, name, context));
    }
}

public sealed partial class CatalogService
{
    internal static bool CatalogFailure(Exception ex) => ex is HttpRequestException or TaskCanceledException or BadHttpRequestException;
    internal JsonObject Require(long id) => db.Entry(id) ?? throw new BadHttpRequestException("Title not found.", 404);
    internal JsonObject? SavedTitle(string provider, string kind, string key)
    {
        Validate(provider, kind, key);
        return RoomDb.Match(Obj(new { provider, kind, key }), db.Entries());
    }
    internal async Task<JsonObject> PublicEntry(string provider, string kind, string key, bool force, CancellationToken ct)
    {
        Validate(provider, kind, key);
        var m = await PublicMetadata(provider, kind, key, force, ct);
        return Obj(new { id = (long?)null, title = m["title"], original = m["original_title"], kind, year = m["year"], metadata = m });
    }

    internal async Task<JsonObject> PublicTitle(string provider, string kind, string key, bool force, CancellationToken ct)
    {
        Validate(provider, kind, key);
        var entries = db.Entries();
        var match = RoomDb.Match(Obj(new { provider, kind, key }), entries);
        if (match != null)
            return Obj(new { library_id = match["id"] });
        var e = await PublicEntry(provider, kind, key, force, ct);
        match = RoomDb.Match(e["metadata"]!.AsObject(), entries);
        return match == null ? await View(e, ct) : Obj(new { library_id = match["id"] });
    }

    async Task<JsonObject?> Lookup(JsonObject entry, CancellationToken ct)
    {
        var aliases = new[]
        {
            S(entry, "original")
        }.Concat(S(entry, "title").Split(" / ")).Select(n => n.Trim()).Where(n => n.Length > 1).Distinct().Take(3).ToList();
        var kind = S(entry, "kind") == "tv" ? "tv" : "movie";
        int year = N(entry["year"]);
        foreach (var alias in aliases)
        {
            var result = await Search(alias, kind, year > 0 ? year : null, ct);
            var candidate = Rows(result).Where(x => year == 0 || N(x["year"]) == year).Select(x => (Title: x, Score: Math.Max(Similarity(alias, S(x, "title")), Similarity(alias, S(x, "original_title"))))).Where(match => match.Score >= 0.89).OrderByDescending(match => match.Score).FirstOrDefault();
            if (candidate.Title != null)
                return await PublicMetadata(S(candidate.Title, "provider"), kind, S(candidate.Title, "key"), ct: ct);
        }

        return null;
    }

    // Match the contiguous-subsequence scoring used for the existing imported library.
    static double Similarity(string a, string b)
    {
        a = IndexName(a);
        b = IndexName(b);
        if (a.Length == 0 || b.Length == 0)
            return 0;
        if (a == b)
            return 1;
        int Blocks(int left, int right, int start, int end)
        {
            int best = 0, at = left, other = start;
            int[] prior = new int[end - start + 1];
            for (int i = left; i < right; i++)
            {
                int[] next = new int[prior.Length];
                for (int j = start; j < end; j++)
                {
                    if (a[i] != b[j])
                        continue;
                    int length = next[j - start + 1] = prior[j - start] + 1;
                    if (length > best)
                    {
                        best = length;
                        at = i - length + 1;
                        other = j - length + 1;
                    }
                }

                prior = next;
            }

            if (best == 0)
                return 0;
            return best + Blocks(left, at, start, other) + Blocks(at + best, right, other + best, end);
        }

        return 2d * Blocks(0, a.Length, 0, b.Length) / (a.Length + b.Length);
    }

    bool SaveMeta(JsonObject e, JsonObject m)
    {
        using var conn = db.Open();
        using var read = conn.CreateCommand();
        read.CommandText = "SELECT metadata FROM titles WHERE id=$id";
        read.Parameters.AddWithValue("$id", N(e["id"]));
        // Preserve escaped and unescaped Unicode in snapshots created by either runtime.
        if (read.ExecuteScalar() is not string original || !JsonNode.DeepEquals(JsonNode.Parse(original), e["metadata"]))
            return false;
        using var cmd = conn.CreateCommand();
        cmd.CommandText = "UPDATE titles SET metadata=$m WHERE id=$id AND metadata=$old AND title=$title AND original=$original AND year IS $year AND kind=$kind";
        cmd.Parameters.AddWithValue("$m", m.ToJsonString());
        cmd.Parameters.AddWithValue("$id", N(e["id"]));
        cmd.Parameters.AddWithValue("$old", original);
        cmd.Parameters.AddWithValue("$title", S(e, "title"));
        cmd.Parameters.AddWithValue("$original", S(e, "original"));
        cmd.Parameters.AddWithValue("$year", e["year"] != null ? N(e["year"]) : DBNull.Value);
        cmd.Parameters.AddWithValue("$kind", S(e, "kind"));
        return cmd.ExecuteNonQuery() > 0;
    }

    internal async Task<JsonObject> Title(long id, bool force, CancellationToken ct)
    {
        var e = Require(id);
        var meta = e["metadata"] as JsonObject ?? new();
        string provider = S(meta, "provider");
        if (force || provider != "" && N(meta["detail_version"]) == 0)
        {
            try
            {
                var m = provider != "" ? await Metadata(provider, S(e, "kind") == "tv" ? "tv" : "movie", S(meta, "key"), force, meta, ct) : await Lookup(e, ct);
                if (m != null)
                {
                    SaveMeta(e, m);
                    e = Require(id);
                }
                else if (force)
                    throw new BadHttpRequestException("No confident match found. Choose a title using Catalog match.", 404);
            }
            catch (Exception ex) when (!force && CatalogFailure(ex) && !ct.IsCancellationRequested)
            {
            }
        }

        return force ? e : await View(e, ct);
    }

    async Task<JsonObject> View(JsonObject e, CancellationToken ct)
    {
        var snap = Snapshot(e);
        var m = Merge(e["metadata"] as JsonObject ?? new(), snap);
        if (Russian(S(m, "russian_title"), S(e, "title"), S(m, "original_title")) == null && LocaleKey(e) is { Length: > 0 } locale)
            m["russian_title"] = db.Cached(locale)?["name"]?.DeepClone();
        var refs = References(e, snap, Saved("franchise-index:v1") ?? new());
        e["metadata"] = m;
        e["rezka_link"] = RezkaApi.Link(e);
        e["rezka"] = snap;
        e["franchise_refs"] = refs;
        e["franchise_ref"] = refs.FirstOrDefault()?.DeepClone();
        e["imdb"] = Rating(S(m, "imdb_id"));
        e["release_updates"] = new ReleaseContext(db).Updates(e, m);
        if (S(e, "kind") == "movie")
        {
            var directors = Definitions["FEATURED_DIRECTORS"]!.AsArray().Select(S).ToHashSet();
            var d = Rows(m["directors"]).FirstOrDefault(x => S(x, "provider") == "tmdb" && directors.Contains(Norm(S(x, "name"))));
            if (d != null)
                e["director_collection"] = Obj(new { group = "director", key = d["key"], name = d["name"] });
        }

        if (S(e, "kind") == "tv")
        {
            bool partial = false;
            var episodes = new List<JsonObject>();
            foreach (var s in Seasons(m))
                try
                {
                    episodes.AddRange(Rows(await Episodes(m, s, ct: ct)));
                }
                catch (Exception ex) when (CatalogFailure(ex) && !ct.IsCancellationRequested)
                {
                    partial = true;
                }

            e["watch_progress"] = Progress.Report(e, m, episodes, partial);
            int season = e["season"] == null ? 1 : N(e["season"]), number = Math.Max(1, N(e["episode"]));
            string id = S(m, "tmdb_id"), ck = $"episode-directors:{id}:{season}:{number}";
            if (m["directors"] is not JsonArray { Count: > 0 } && Numeric(id))
            {
                var directors = db.Cached(ck) as JsonArray;
                if ((directors == null || db.Stamp(ck) < N(m["updated"])) && vault.Get("tmdb") != null)
                    try
                    {
                        var credits = await Request("tmdb", $"/tv/{id}/season/{season}/episode/{number}/credits", "", ct);
                        directors = Arr(Rows(credits["crew"]).Where(x => S(x, "job") == "Director").Select(x => Credit(x, "tmdb")));
                        db.Cache(ck, directors);
                    }
                    catch (Exception ex) when (CatalogFailure(ex) && !ct.IsCancellationRequested)
                    {
                    }

                if (directors?.Count > 0)
                {
                    m["directors"] = directors;
                    m["directors_scope"] = $"S{season:D2} E{number:D2}";
                }
            }
        }

        if (e["id"] != null)
            e["card_status"] = Progress.Card(e, e["watch_progress"] as JsonObject);
        return e;
    }

    internal async Task<IResult> Trailer(JsonObject e, bool open, CancellationToken ct)
    {
        var m = e["metadata"] as JsonObject ?? new();
        var kind = S(e, "kind") == "tv" ? "tv" : "movie";
        var id = First(m["tmdb_id"], S(m, "provider") == "tmdb" ? m["key"] : null);
        JsonNode? trailer = m["trailer"];
        if (!m.ContainsKey("trailer"))
            try
            {
                if (!Numeric(id))
                {
                    var names = new[]
                    {
                        m["title"],
                        m["original_title"],
                        e["original"],
                        e["title"]
                    }.SelectMany(x => S(x).Split(" / ")).Select(x => x.Trim()).Where(x => x != "").Distinct().Take(3).ToList();
                    int year = N(m["year"] ?? e["year"]);
                    string Quote(string text) => System.Text.Json.JsonSerializer.Serialize(text, new System.Text.Json.JsonSerializerOptions { Encoder = System.Text.Encodings.Web.JavaScriptEncoder.UnsafeRelaxedJsonEscaping });
                    string json = "[" + Quote(kind) + ", " + Quote(S(m, "imdb_id")) + ", " + (year > 0 ? year.ToString() : "null") + ", [" + string.Join(", ", names.Select(Quote)) + "]]";
                    string lookupKey = "trailer-match:" + Convert.ToHexStringLower(System.Security.Cryptography.SHA256.HashData(System.Text.Encoding.UTF8.GetBytes(json)));
                    var savedId = Saved(lookupKey);
                    if (savedId != null && db.Stamp(lookupKey) >= N(m["updated"]))
                        id = S(savedId, "id");
                    else
                    {
                        if (vault.Get("tmdb") == null)
                            throw new BadHttpRequestException("Connect TMDB in Settings to look up trailers.", 503);
                        if (Regex.IsMatch(S(m, "imdb_id"), @"^tt\d{5,12}$"))
                        {
                            var found = await Request("tmdb", "/find/" + S(m, "imdb_id"), "external_source=imdb_id", ct);
                            if (found[kind + "_results"] is JsonArray { Count: 1 } list)
                                id = S(list[0], "id");
                        }
                        else if (year > 0)
                        {
                            var ids = new HashSet<string>();
                            foreach (var name in names)
                                foreach (var option in await SearchTmdb(name, kind, year, ct))
                                    if (N(option["year"]) == year && names.Select(Norm).Any(n => n == Norm(S(option, "title")) || n == Norm(S(option, "original_title"))))
                                        ids.Add(S(option, "key"));
                            if (ids.Count == 1)
                                id = ids.Single();
                        }

                        db.Cache(lookupKey, Obj(new { id = Nonempty(id) }));
                    }
                }

                if (Numeric(id))
                {
                    var ck = $"trailer:tmdb:{kind}:{id}";
                    var saved = Saved(ck);
                    if (saved != null && (db.Stamp(ck) >= N(m["updated"]) || vault.Get("tmdb") == null))
                        trailer = saved["trailer"];
                    else
                    {
                        var raw = await Request("tmdb", $"/{kind}/{id}/videos", "language=en-US", ct);
                        trailer = TrailerCandidate(raw["results"]);
                        db.Cache(ck, Obj(new { trailer }));
                    }
                }
            }
            catch (Exception ex) when (open && CatalogFailure(ex) && !ct.IsCancellationRequested)
            {
            }

        if (!open)
            return Results.Json(Obj(new { trailer }));
        string youtube = S(trailer, "key");
        if (Regex.IsMatch(youtube, @"^[a-zA-Z0-9_-]{11}$"))
            return Results.Redirect("https://www.youtube.com/watch?v=" + youtube);
        var term = string.Join(' ', new[] { First(m["title"], e["original"], e["title"]), First(m["year"], e["year"]), kind == "tv" ? "TV series" : "", "official trailer" }.Where(p => p != ""));
        return Results.Redirect("https://www.youtube.com/results?search_query=" + Uri.EscapeDataString(term));
    }

    readonly object enrichLock = new();
    Task<int>? enriching;
    internal JsonObject Enrich(bool start)
    {
        lock (enrichLock)
        {
            if (start && enriching?.IsCompleted != false)
                enriching = Task.Run(async () =>
                {
                    int n = 0;
                    foreach (var e in db.Entries().Where(e => e["metadata"] is not JsonObject { Count: > 0 } && (S(e, "kind") == "tv" || vault.Get("tmdb") != null)))
                        try
                        {
                            var meta = await Lookup(e, CancellationToken.None);
                            if (meta != null && SaveMeta(e, meta))
                                n++;
                        }
                        catch (Exception ex) when (CatalogFailure(ex))
                        {
                        }

                    return n;
                });
            return Obj(new { active = enriching?.IsCompleted == false, matched = enriching?.IsCompletedSuccessfully == true ? (int?)enriching.Result : null });
        }
    }
}
