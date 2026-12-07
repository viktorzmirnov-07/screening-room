using System.Text.Json.Nodes;
using System.Text.RegularExpressions;
using Microsoft.Data.Sqlite;

public sealed partial class CatalogService
{
    static readonly Lazy<JsonObject> franchiseData = new(() => JsonNode.Parse(File.ReadAllText(Path.Combine(AppContext.BaseDirectory, "FranchiseData.json")))!.AsObject());
    static JsonObject Definitions => franchiseData.Value;

    static string Identity(JsonObject m) => $"{(S(m, "tmdb_id") != "" ? "tmdb" : S(m, "provider"))}:{S(m, "kind")}:{First(m["tmdb_id"], m["key"], m["title"])}";
    static string IndexName(string n) => Regex.Replace(Norm(n), @"^(marvel s |marvel studios )", "");
    static IEnumerable<JsonArray> IndexRows(JsonObject index, string key) => (key == "marvel" ? index.Where(x => x.Key.StartsWith("marvel-")).SelectMany(x => x.Value as JsonArray ?? []) : (index[key] as JsonArray ?? [])).OfType<JsonArray>().Where(x => x.Count == 4 && x[3] is JsonObject);
    static IEnumerable<string> Memberships(JsonObject e, JsonObject index)
    {
        var m = e["metadata"] as JsonObject ?? new();
        var title = Norm(First(m["title"], e["original"], e["title"]));
        var names = new[]
        {
            S(m, "title"),
            S(e, "original"),
            S(e, "title")
        }.Where(n => n != "").Select(IndexName).ToHashSet();
        var kinds = S(e, "kind");
        var years = new[]
        {
            N(e["year"]),
            N(m["year"])
        };
        var id = Identity(m);
        var groups = new List<string>();
        foreach (var (key, value) in Definitions["UNIVERSES"]!.AsObject())
        {
            if (Regex.IsMatch(title, S(value?[1])) || key != "marvel" && IndexRows(index, key).Any(row => id.StartsWith("tmdb:") && Identity(row[3]!.AsObject()) == id || S(row[0]) == kinds && years.Contains(N(row[1])) && (names.Contains(IndexName(S(row[2]))) || names.Contains(IndexName(S(row[3], "title"))))))
                groups.Add(key);
        }

        if (groups.Any(x => x.StartsWith("marvel-")))
            groups.Add("marvel");
        return groups;
    }

    static JsonObject LibraryPart(JsonObject e)
    {
        var p = e["metadata"]?.DeepClone().AsObject() ?? new();
        p["title"] = First(p["title"], e["original"], e["title"]);
        p["year"] = e["year"]?.DeepClone();
        p["kind"] = e["kind"]?.DeepClone();
        p["library_id"] = e["id"]?.DeepClone();
        p["my_rating"] = e["rating"]?.DeepClone();
        p["watch_status"] = e["status"]?.DeepClone();
        return p;
    }

    static JsonObject Mark(JsonObject part, List<JsonObject> entries)
    {
        var p = part.DeepClone().AsObject();
        var e = RoomDb.Match(p, entries);
        if (e == null)
            return p;
        var m = e["metadata"] as JsonObject ?? new();
        p["library_id"] = e["id"]?.DeepClone();
        p["my_rating"] = e["rating"]?.DeepClone();
        p["watch_status"] = e["status"]?.DeepClone();
        if (S(m, "imdb_id") != "")
            p["imdb_id"] = m["imdb_id"]!.DeepClone();
        if (S(m, "poster") != "" && (S(p, "poster") == "" || S(p, "poster") == S(m, "poster")))
        {
            p["poster"] = m["poster"]!.DeepClone();
            if (p["poster_original"] == null)
                p["poster_original"] = m["poster_original"]?.DeepClone();
        }

        return p;
    }

    static JsonArray References(JsonObject e, JsonObject? snapshot, JsonObject index)
    {
        var refs = new JsonArray();
        if (S(e, "franchise") != "")
            refs.Add(Obj(new { group = "custom", key = Norm(S(e, "franchise")), name = e["franchise"] }));
        foreach (var id in Memberships(e, index))
            refs.Add(Obj(new { group = "universe", key = id, name = Definitions["UNIVERSES"]?[id]?[0], has_guide = Definitions["GUIDES"]?[id] != null }));
        if (e["metadata"]?["collection"] is JsonObject collection && (refs.Count == 0 || Rows(refs).Any(x => S(x, "key").StartsWith("marvel"))))
            refs.Add(Obj(new { group = "collection", name = collection["name"], key = S(collection, "key") }));
        if (refs.Count == 0 && e["id"] != null && snapshot?["data"]?["parts"] is JsonArray { Count: > 0 })
            refs.Add(Obj(new { group = "rezka", key = S(e, "id"), name = "Franchise" }));
        return refs;
    }

    JsonObject? Snapshot(JsonObject e)
    {
        var url = RezkaApi.Link(e);
        return string.IsNullOrEmpty(url) ? null : Saved("rezka:" + url) ?? Saved("rezka-attempt:" + url);
    }

    async Task<JsonObject> Collection(string key, bool force, CancellationToken ct)
    {
        var ck = "collection:" + key;
        var saved = Saved(ck);
        if (!force && saved != null)
            return saved;
        var raw = await Request("tmdb", "/collection/" + key, "language=en-US", ct);
        var result = Obj(new { key, name = raw["name"], summary = raw["overview"], source = Source("tmdb", "collection", key), parts = Rows(raw["parts"]).Select(x => Tmdb(x, S(x, "media_type") == "tv" ? "tv" : "movie")) });
        db.Cache(ck, result);
        return result;
    }

    JsonObject? Rating(string id)
    {
        if (!Regex.IsMatch(id, @"^tt[0-9]{5,12}$"))
            return null;
        double? score = null;
        int? votes = null;
        var file = Path.Combine(db.Root, "imdb.sqlite");
        if (File.Exists(file))
        {
            using var connection = new SqliteConnection(new SqliteConnectionStringBuilder { DataSource = file, Mode = SqliteOpenMode.ReadOnly, Pooling = false }.ToString());
            connection.Open();
            using var cmd = connection.CreateCommand();
            cmd.CommandText = "SELECT rating,votes FROM ratings WHERE id=$id";
            cmd.Parameters.AddWithValue("$id", id);
            using var reader = cmd.ExecuteReader();
            if (reader.Read())
            {
                score = reader.GetDouble(0);
                votes = reader.GetInt32(1);
            }
        }

        return Obj(new { score, votes, source = $"https://www.imdb.com/title/{id}/" });
    }

    internal async Task<JsonObject> Franchise(string group, string key, string titleId, bool force, CancellationToken ct)
    {
        if (key.Length > 120 || group is not ("collection" or "universe" or "custom" or "rezka" or "director") || group is "collection" or "rezka" or "director" && !Numeric(key) || group == "universe" && Definitions["UNIVERSES"]?[key] == null)
            throw new BadHttpRequestException("Unknown franchise.", 404);
        var entries = db.Entries();
        var index = Saved("franchise-index:v1") ?? new();
        var current = long.TryParse(group == "rezka" ? key : titleId, out var id) ? db.Entry(id) : null;
        var snap = current != null ? Snapshot(current) : null;
        if (current != null && !Rows(References(current, snap, index)).Any(x => S(x, "group") == group && S(x, "key") == key))
        {
            current = null;
            snap = null;
        }

        var result = Obj(new { group, key, name = "", partial = false });
        var parts = new List<JsonObject>();
        var rows = group == "universe" ? IndexRows(index, key).ToList() : [];
        var collection = group == "collection" ? key : S(current?["metadata"]?["collection"], "key");
        if (group == "universe" && collection == "" && rows.Count == 0 && key != "marvel")
            collection = entries.Where(e => Memberships(e, index).Contains(key)).Select(e => S(e["metadata"]?["collection"], "key")).FirstOrDefault(x => x != "") ?? "";
        if (rows.Count > 0)
            collection = "";
        if (collection != "")
        {
            try
            {
                var c = await Collection(collection, force, ct);
                result["name"] = c["name"]?.DeepClone();
                result["source"] = c["source"]?.DeepClone();
                parts.AddRange(Rows(c["parts"]));
            }
            catch (Exception ex) when (group != "collection" && CatalogFailure(ex))
            {
                result["partial"] = true;
            }
        }

        if (group == "universe")
        {
            var definition = Definitions["UNIVERSES"]![key]!;
            result["name"] = definition[0]?.DeepClone();
            if (Definitions["OFFICIAL"]?[key] is JsonArray official)
            {
                result["source_label"] = official[0]?.DeepClone();
                result["source"] = official[1]?.DeepClone();
            }

            if (key.StartsWith("marvel"))
                result["related_groups"] = Arr(Definitions["UNIVERSES"]!.AsObject().Where(x => x.Key.StartsWith("marvel") && x.Key != key).Select(x => new { key = x.Key, name = x.Value?[0] }));
            foreach (var r in rows)
            {
                var p = r[3]!.DeepClone().AsObject();
                p["kind"] = r[0]?.DeepClone();
                p["year"] = r[1]?.DeepClone();
                p["index_title"] = r[2]?.DeepClone();
                p["title"] = S(r[0]) == "tv" && N(r[1]) == 1966 && S(r[2]) == "Star Trek" ? "Star Trek: The Original Series" : S(r[2]);
                parts.Add(p);
            }

            if (key == "hunger-games" && collection != "131635")
                try
                {
                    var c = await Collection("131635", force, ct);
                    parts.AddRange(Rows(c["parts"]));
                    result["source"] = c["source"]?.DeepClone();
                }
                catch (Exception ex) when (CatalogFailure(ex))
                {
                    result["partial"] = true;
                }

            foreach (var extra in (definition[2] as JsonArray ?? []).OfType<JsonArray>().Where(x => !parts.Any(p => Identity(p) == $"tmdb:{x[0]}:{x[1]}")))
                try
                {
                    parts.Add(await PublicMetadata("tmdb", S(extra[0]), S(extra[1]), force, ct));
                }
                catch (Exception ex) when (CatalogFailure(ex))
                {
                    result["partial"] = true;
                }

            parts.AddRange(entries.Where(e => Memberships(e, index).Contains(key)).Select(LibraryPart));
        }

        if (group == "director")
        {
            var p = await Person("tmdb", key, force, ct);
            result["name"] = S(p, "name") + " films";
            result["source"] = p["source"]?.DeepClone();
            parts.AddRange(Rows(p["directing"]).Where(x => S(x, "kind") == "movie"));
        }

        if (group == "custom")
        {
            var found = entries.Where(e => Norm(S(e, "franchise")) == key).ToList();
            if (found.Count == 0)
                throw new BadHttpRequestException("Unknown collection.", 404);
            result["name"] = found[0]["franchise"]?.DeepClone();
            parts.AddRange(found.Select(LibraryPart));
        }

        if (group == "rezka")
        {
            if (current == null)
                throw new BadHttpRequestException("Unknown title.", 404);
            result["name"] = "Franchise";
        }

        if (current != null)
            parts.Add(LibraryPart(current));
        var unique = new Dictionary<string, JsonObject>();
        foreach (var p in parts)
        {
            var marked = Mark(p, entries);
            var identity = S(marked, "library_id") != "" ? "library:" + S(marked, "library_id") : Identity(marked);
            if (!unique.TryGetValue(identity, out var existing))
                unique[identity] = marked;
            else
                foreach (var pair in marked.Where(f => existing[f.Key] == null))
                    existing[pair.Key] = pair.Value?.DeepClone();
        }

        foreach (var linked in Rows(snap?["data"]?["parts"]))
        {
            var e = entries.FirstOrDefault(x => S(x, "rezka_url") == S(linked, "source"));
            if (e != null)
            {
                unique.TryAdd("library:" + S(e, "id"), LibraryPart(e));
                continue;
            }

            var yearMatches = unique.Values.Where(x => N(x["year"]) == N(linked["year"])).ToList();
            if (yearMatches.Count == 1)
                yearMatches[0]["rezka_source"] = linked["source"]?.DeepClone();
            else
                unique["rezka:" + S(linked, "source")] = linked;
        }

        var releases = new ReleaseContext(db);
        foreach (var p in unique.Values)
        {
            string imdb = S(p, "imdb_id"), tmdbId = S(p, "tmdb_id"), kind = S(p, "kind") == "tv" ? "tv" : "movie", ck = $"external-imdb:{kind}:{tmdbId}";
            if (imdb == "" && Numeric(tmdbId))
            {
                var ext = Saved(ck);
                imdb = S(ext, "imdb_id");
                if ((ext == null || force && imdb == "") && vault.Get("tmdb") != null)
                    try
                    {
                        var ids = await Request("tmdb", $"/{kind}/{tmdbId}/external_ids", "", ct);
                        db.Cache(ck, Obj(new { imdb_id = ids["imdb_id"] }));
                        imdb = S(ids, "imdb_id");
                    }
                    catch (Exception ex) when (CatalogFailure(ex))
                    {
                        result["partial"] = true;
                    }
            }

            p["imdb"] = Rating(imdb);
            p["release_update"] = releases.Updates(p, p, true);
        }

        result["parts"] = Arr(unique.Values.OrderByDescending(x => Nonempty(S(x, "release_date")) ?? S(x, "year") + "-12-31").ThenByDescending(x => S(x, "title")));
        if (group == "universe" && Definitions["GUIDES"]?[key]?.DeepClone() is JsonObject guide)
        {
            var sections = new JsonArray();
            foreach (var s in guide["sections"]!.AsArray().OfType<JsonArray>())
            {
                var items = new JsonArray();
                foreach (var step in s[1]!.AsArray().OfType<JsonArray>())
                {
                    var r = rows.FirstOrDefault(x => S(x[0]) == S(step[0]) && N(x[1]) == N(step[1]) && S(x[2]) == S(step[2]));
                    var p = r == null ? null : unique.Values.FirstOrDefault(x => Identity(x) == Identity(r[3]!.AsObject()));
                    var item = p?.DeepClone().AsObject() ?? Obj(new { kind = step[0], year = step[1], title = step[2] });
                    item["note"] = step[3]?.DeepClone();
                    items.Add(item);
                }

                sections.Add(Obj(new { label = s[0], items }));
            }

            guide["sections"] = sections;
            result["guide"] = guide;
        }

        return result;
    }

    internal JsonObject Genre(string slug)
    {
        var titles = new List<JsonObject>();
        string name = "";
        foreach (var e in db.Entries())
        {
            var m = Merge(e["metadata"] as JsonObject ?? new(), Snapshot(e));
            var g = (m["genres"] as JsonArray ?? []).Select(S).FirstOrDefault(s => Norm(s).Replace(' ', '-') == slug);
            if (g != null)
            {
                name = g;
                titles.Add(LibraryPart(e));
            }
        }

        if (name == "")
            throw new BadHttpRequestException("Unknown genre.", 404);
        return Obj(new { name, titles });
    }
}
