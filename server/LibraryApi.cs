using System.Globalization;
using System.Net.Http.Headers;
using System.Text.Json.Nodes;
using System.Text.RegularExpressions;
using Microsoft.Data.Sqlite;
using static FeatureJson;

public static class LibraryApi
{
    static readonly string[] Statuses = ["watching", "watched", "watchlist", "paused", "dropped", "logged"];
    static readonly Dictionary<string, string> Regions = new() { ["UA"] = "Ukraine", ["US"] = "United States", ["GB"] = "United Kingdom", ["PL"] = "Poland", [""] = "Any market" };
    public static void Map(WebApplication app)
    {
        app.MapGet("/api/state", (RoomDb room, Vault vault, HostAccess access, HttpRequest request) =>
        {
            var entries = room.Entries();
            CatalogApi.DecorateState(room, entries);
            var config = Configuration(room, vault, access, request);
            var ids = entries.Where(e => S(e, "status") is not ("watchlist" or "dropped")).ToDictionary(e => S(e, "id"));
            using var db = room.Open();
            using var cmd = Command(db, null, "SELECT body FROM cache WHERE key GLOB $key ORDER BY timestamp DESC,rowid DESC LIMIT 1", ("$key", "calendar:v2:library:*:" + config["region"] + ":*"));
            var saved = cmd.ExecuteScalar() as string;
            var rows = new JsonArray();
            foreach (var row in Rows(saved == null ? null : JsonNode.Parse(saved)?["releases"]))
            {
                if (!ids.TryGetValue(S(row, "id"), out var entry)) continue;
                if (string.CompareOrdinal(S(row, "date"), Today) < 0) continue;
                var copy = row.DeepClone().AsObject();
                foreach (var field in new[] { "poster", "poster_original", "provider", "key", "tmdb_id" })
                    if (copy[field] == null) copy[field] = entry["metadata"]?[field]?.DeepClone();
                rows.Add(copy);
            }
            config["entries"] = ArrayOf(entries);
            config["home_releases"] = rows;
            return Results.Json(config);
        });
        app.MapPost("/api/settings", Settings);
        app.MapPost("/api/import", HistoryImport.Import);
        app.MapPost("/api/titles", (JsonObject body, RoomDb room, CatalogService catalog, CancellationToken ct) => Save(null, body, room, catalog, ct));
        app.MapPatch("/api/titles/{id:long}", (long id, JsonObject body, RoomDb room, CatalogService catalog, CancellationToken ct) => Save(id, body, room, catalog, ct));
        app.MapPost("/api/titles/quick-add", QuickAdd);
        app.MapPatch("/api/titles/{id:long}/status", (long id, JsonObject body, RoomDb room) =>
        {
            var status = S(body, "status");
            if (!Statuses.Contains(status) || status == "logged") throw Fail("Choose a valid watch status.");
            using var db = room.Open();
            using var tx = db.BeginTransaction();
            using var cmd = Command(db, tx, "UPDATE titles SET status=$status,status_date=$today,watched_on=CASE WHEN $status='watched' THEN COALESCE(watched_on,$today) ELSE watched_on END WHERE id=$id", ("$status", status), ("$today", Today), ("$id", id));
            if (cmd.ExecuteNonQuery() == 0) throw Fail("Title not found.", 404);
            var entry = RoomDb.Read(db, tx, id).Single();
            tx.Commit();
            var entries = new List<JsonObject> { entry };
            CatalogApi.DecorateState(room, entries);
            return Results.Json(entry);
        });
        app.MapPatch("/api/titles/{id:long}/taste", (long id, JsonObject body, RoomDb room) =>
        {
            if (body["excluded"] is not JsonValue v || !v.TryGetValue<bool>(out var excluded)) throw Fail("Choose whether to exclude this title.");
            using var db = room.Open();
            using var tx = db.BeginTransaction();
            using var cmd = Command(db, tx, "UPDATE titles SET taste_excluded=$value WHERE id=$id", ("$value", excluded), ("$id", id));
            if (cmd.ExecuteNonQuery() == 0) throw Fail("Title not found.", 404);
            if (excluded) TournamentApi.WithdrawTitle(db, tx, id);
            tx.Commit();
            return Results.Ok(new { id, taste_excluded = excluded });
        });
        app.MapDelete("/api/titles/{id:long}", (long id, RoomDb room) =>
        {
            using var db = room.Open();
            using var tx = db.BeginTransaction();
            using var cmd = Command(db, tx, "DELETE FROM titles WHERE id=$id", ("$id", id));
            if (cmd.ExecuteNonQuery() == 0) throw Fail("Title not found.", 404);
            // Saved recommendations, calendars and bookmarked URLs can outlive the title.
            using var retire = Command(db, tx, """
                INSERT INTO cache(key,body,timestamp) VALUES('library:retired-title-id',CAST($id AS TEXT),unixepoch())
                ON CONFLICT(key) DO UPDATE SET body=excluded.body,timestamp=excluded.timestamp
                WHERE CAST(cache.body AS INTEGER)<$id
                """, ("$id", id));
            retire.ExecuteNonQuery();
            TournamentApi.WithdrawTitle(db, tx, id);
            tx.Commit();
            return Results.Ok(new { deleted = true });
        });
    }
    static JsonObject Configuration(RoomDb room, Vault vault, HostAccess access, HttpRequest request)
    {
        var region = room.Cached("region")?.ToString();
        return Obj(new
        {
            tmdb = !string.IsNullOrEmpty(vault.Get("tmdb")),
            openai = !string.IsNullOrEmpty(vault.Get("openai")),
            preview = access.IsPreview,
            local_setup = access.LocalSetup(request),
            region = region != null && Regions.ContainsKey(region) ? region : "UA",
            regions = Regions
        });
    }
    static async Task<IResult> Settings(JsonObject body, RoomDb room, Vault vault, IHttpClientFactory factory, CatalogService catalog, HostAccess access, HttpRequest request, CancellationToken ct)
    {
        if (body.ContainsKey("region") && (body["region"] is not JsonValue region || !region.TryGetValue<string>(out var name) || !Regions.ContainsKey(name)))
            throw Fail("Choose a release market.");
        if (body.ContainsKey("service"))
        {
            if (!access.LocalSetup(request)) throw Fail("Open Screening Room at 127.0.0.1 on this PC to change API credentials.", 403);
            var service = S(body, "service");
            if (service is not ("tmdb" or "openai") || body["token"] is not JsonValue v || !v.TryGetValue<string>(out var input)) throw Fail("Invalid connection.");
            var token = input.Trim();
            if (token.Length > 0 && (!Regex.IsMatch(token, @"^[A-Za-z0-9._-]{16,2048}$") || service == "tmdb" && token.Count(c => c == '.') != 2))
                throw Fail(service == "tmdb" ? "Enter your TMDB API Read Access Token." : "Enter a valid OpenAI API key.");
            if (service == "tmdb" && token.Length > 0)
            {
                using var http = factory.CreateClient();
                using var req = new HttpRequestMessage(HttpMethod.Get, "https://api.themoviedb.org/3/configuration");
                req.Headers.Authorization = new AuthenticationHeaderValue("Bearer", token);
                using var res = await http.SendAsync(req, ct);
                if ((int)res.StatusCode is 401 or 403) throw Fail("TMDB rejected the read access token.");
                res.EnsureSuccessStatusCode();
            }
            vault.Set(service, token);
            if (service == "tmdb" && token.Length > 0) catalog.Enrich(true);
        }
        if (body.ContainsKey("region")) room.Cache("region", JsonValue.Create(S(body, "region"))!);
        return Results.Json(Configuration(room, vault, access, request));
    }
    internal static JsonObject Clean(JsonObject body, JsonObject? old = null)
    {
        var entry = new JsonObject();
        foreach (var (field, limit) in new (string, int)[] { ("title", 250), ("original", 250), ("audio", 120), ("notes", 5000), ("import_note", 2000), ("franchise", 120), ("rezka_url", 400), ("kind", 10), ("status", 15) })
        {
            var s = S(field != "import_note" && body.ContainsKey(field) ? body : old, field).Trim();
            if (s.Length > limit) throw Fail(field + " is too long.");
            entry[field] = s;
        }
        if (S(entry, "title") == "" || S(entry, "kind") is not ("movie" or "tv" or "other") || !Statuses.Contains(S(entry, "status"))) throw Fail("Enter a title and choose its format and status.");
        foreach (var (field, min, max) in new (string, int, int)[] { ("year", 1870, 2200), ("season", 0, 999), ("episode", 1, 9999), ("rating", 1, 10) })
        {
            var s = S(body.ContainsKey(field) ? body : old, field);
            if (s.Length == 0) entry[field] = null;
            else if (int.TryParse(s, NumberStyles.None, CultureInfo.InvariantCulture, out var n) && n >= min && n <= max) entry[field] = n;
            else throw Fail("Invalid " + field + ".");
        }
        if (S(entry, "kind") != "tv") { entry["season"] = null; entry["episode"] = null; }
        if (entry["episode"] != null && entry["season"] == null) throw Fail("Choose the episode’s season.");
        var date = S(body.ContainsKey("watched_on") ? body : old, "watched_on");
        if (date.Length > 0 && !DateOnly.TryParseExact(date, "yyyy-MM-dd", out _)) throw Fail("Enter a valid watch date.");
        entry["watched_on"] = date.Length == 0 ? null : date;
        entry["rezka_url"] = RezkaApi.ValidUrl(S(entry, "rezka_url"));
        return entry;
    }
    internal static long Write(SqliteConnection db, SqliteTransaction tx, JsonObject fields, JsonObject? metadata, long? id = null, bool ignoreExisting = false)
    {
        var identity = S(fields, "kind") + "|" + Norm(S(fields, "title")) + "|" + S(fields, "year");
        using var collision = Command(db, tx, "SELECT metadata FROM titles WHERE identity=$identity AND id IS NOT $id", ("$identity", identity), ("$id", id));
        if (collision.ExecuteScalar() is string other)
        {
            var otherIds = RoomDb.ProviderIds(JsonNode.Parse(other));
            var own = RoomDb.ProviderIds(metadata ?? (id.HasValue ? RoomDb.Read(db, tx, id).FirstOrDefault()?["metadata"] : null));
            var shared = own.Keys.Intersect(otherIds.Keys).Order().ToArray();
            if (shared.Length > 0 && shared.All(p => own[p] != otherIds[p])) identity += "|" + shared[0] + "|" + own[shared[0]];
        }
        fields["identity"] = identity;
        if (metadata != null) fields["metadata"] = metadata.ToJsonString();
        using var command = db.CreateCommand();
        command.Transaction = tx;
        // Only server-constructed field maps reach this method.
        var keys = fields.Select(pair => pair.Key).ToArray();
        foreach (var pair in fields) command.Parameters.AddWithValue("$" + pair.Key, (object?)pair.Value?.ToString() ?? DBNull.Value);
        if (id.HasValue)
        {
            command.CommandText = "UPDATE titles SET " + string.Join(',', keys.Select(k => k + "=$" + k)) + " WHERE id=$id RETURNING id";
            command.Parameters.AddWithValue("$id", id.Value);
        }
        else
        {
            const string nextId = "1+max(coalesce((SELECT max(id) FROM titles),0),coalesce((SELECT CAST(body AS INTEGER) FROM cache WHERE key='library:retired-title-id'),0))";
            command.CommandText = "INSERT INTO titles (id," + string.Join(',', keys) + ") VALUES (" + nextId + "," + string.Join(',', keys.Select(k => "$" + k)) + ")" +
                (ignoreExisting ? " ON CONFLICT(identity) DO NOTHING" : "") + " RETURNING id";
        }
        return command.ExecuteScalar() as long? ?? 0;
    }

    static async Task<IResult> Save(long? id, JsonObject body, RoomDb room, CatalogService catalog, CancellationToken ct)
    {
        JsonObject? matched = null;
        var original = id.HasValue ? room.Entry(id.Value) ?? throw Fail("Title not found.", 404) : null;
        var input = Clean(body, original);
        if (body["match"] != null)
        {
            if (body["match"] is not JsonObject sel || S(sel, "provider") is not ("tmdb" or "tvmaze") ||
                !Regex.IsMatch(S(sel, "key"), @"^[1-9][0-9]{0,13}$") || S(sel, "provider") == "tvmaze" && S(input, "kind") != "tv") throw Fail("Choose a valid catalog match.");
            matched = await catalog.PublicMetadata(S(sel, "provider"), S(input, "kind") == "tv" ? "tv" : "movie", S(sel, "key"), ct: ct);
            if (matched.Count == 0) throw Fail("Catalog details unavailable.");
        }
        using var db = room.Open();
        using var tx = db.BeginTransaction();
        var old = id.HasValue ? RoomDb.Read(db, tx, id).SingleOrDefault() ?? throw Fail("Title not found.", 404) : null;
        var fields = Clean(body, old);
        if (matched != null)
        {
            if (S(fields, "kind") != S(input, "kind")) throw Fail("The format changed during catalog lookup. Try again.", 409);
            fields["original"] = First(S(matched, "original_title"), S(matched, "title"));
            if (fields["year"] == null) fields["year"] = matched["year"]?.DeepClone();
            var part = matched.DeepClone().AsObject(); part["kind"] = S(fields, "kind");
            if (RoomDb.Match(part, RoomDb.Read(db, tx).Where(e => S(e, "id") != id?.ToString())) is { } duplicate) throw Fail("Already saved as " + Name(duplicate) + ".", 409);
        }
        if (old == null || S(old, "status") != S(fields, "status") || S(fields, "status") == "watched" && S(old, "watched_on") != S(fields, "watched_on"))
            fields["status_date"] = S(fields, "status") == "watched" ? First(S(fields, "watched_on"), Today) : Today;
        var key = Write(db, tx, fields, matched ?? (old != null && S(old, "kind") != S(fields, "kind") ? new JsonObject() : null), id);
        var saved = RoomDb.Read(db, tx, key).Single();
        tx.Commit();
        return Results.Json(saved, statusCode: id.HasValue ? 200 : 201);
    }

    static IResult QuickAdd(JsonObject body, RoomDb room)
    {
        var status = S(body, "status");
        if (status is not ("watched" or "watchlist")) throw Fail("Choose Watched or Watch Later.");
        var id = N(body, "library_id");
        var meta = new JsonObject();
        JsonObject? fields = null;
        if (body["library_id"] != null && !(id > 0)) throw Fail("Choose a valid library title.");
        if (!id.HasValue)
        {
            if (S(body, "kind") is not ("tv" or "movie")) throw Fail("Choose a movie or show.");
            var input = Obj(new { title = S(body, "title"), year = body["year"], original = S(body, "original_title"), kind = S(body, "kind"), status, rezka_url = S(body, "rezka_url") });
            fields = Clean(input);
            var tmdb = S(body, "tmdb_id");
            var provider = First(S(body, "provider"), tmdb != "" ? "tmdb" : "");
            var key = First(S(body, "key"), tmdb);
            if (provider != "" || key != "")
            {
                if (provider is not ("tmdb" or "tvmaze") || !Regex.IsMatch(key, "^[1-9][0-9]{0,13}$") ||
                    tmdb != "" && (!Regex.IsMatch(tmdb, "^[1-9][0-9]{0,13}$") || provider == "tmdb" && key != tmdb) ||
                    provider == "tvmaze" && S(body, "kind") != "tv") throw Fail("Choose a valid catalog title.");
                meta = room.Cached("public:" + provider + ":" + S(body, "kind") + ":" + key) as JsonObject ?? Obj(new
                {
                    provider,
                    key,
                    kind = S(body, "kind"),
                    title = S(body, "title"),
                    original_title = S(body, "original_title"),
                    year = body["year"],
                    source = provider == "tmdb" ? "https://www.themoviedb.org/" + S(body, "kind") + "/" + key : "https://www.tvmaze.com/shows/" + key
                });
                if (provider == "tmdb" || tmdb != "") meta["tmdb_id"] = provider == "tmdb" ? key : tmdb;
                foreach (var field in new[] { "poster", "poster_original" })
                    if (meta[field] == null && S(body, field) is { Length: > 0 and <= 2048 } url && Uri.TryCreate(url, UriKind.Absolute, out var uri) && uri.Scheme == "https") meta[field] = url;
                fields["original"] = First(S(meta, "original_title"), S(fields, "original"));
                if (meta["year"] != null) fields["year"] = meta["year"]!.DeepClone();
            }
        }
        using var db = room.Open();
        using var tx = db.BeginTransaction();
        var part = meta.DeepClone().AsObject();
        if (fields != null) foreach (var field in new[] { "title", "year", "kind", "rezka_url", "original" }) part[field == "original" ? "original_title" : field] = fields[field]?.DeepClone();
        var entry = id.HasValue ? RoomDb.Read(db, tx, id).SingleOrDefault() ?? throw Fail("This title was removed. Reload to add it again.", 404) : RoomDb.Match(part, RoomDb.Read(db, tx));
        if (entry != null)
        {
            var promoted = S(entry, "status") == "watchlist" && status == "watched";
            if (promoted) { using var cmd = Command(db, tx, "UPDATE titles SET status='watched',status_date=$date WHERE id=$id", ("$date", Today), ("$id", S(entry, "id"))); cmd.ExecuteNonQuery(); }
            tx.Commit();
            return Results.Ok(new { id = N(entry, "id"), status = promoted ? status : S(entry, "status"), created = false, changed = promoted });
        }
        fields!["status_date"] = Today;
        var added = Write(db, tx, fields, meta);
        tx.Commit();
        return Results.Json(new { id = added, status, created = true, changed = true }, statusCode: 201);
    }
}
