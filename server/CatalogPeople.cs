using System.Text.Json.Nodes;
using System.Text.RegularExpressions;

public sealed partial class CatalogService
{
    internal async Task<JsonArray> PeopleSearch(string query, bool remote, CancellationToken ct)
    {
        var term = PersonName(query);
        if (term.Length < 2 || term.Length > 150)
            return [];
        if (remote)
        {
            if (query.Length < 3 || vault.Get("tmdb") == null)
                return [];
            var k = "people-search:" + query.ToLowerInvariant();
            if (db.Cached(k) is JsonArray cached && Now - db.Stamp(k) < 86400)
                return cached;
            var raw = await Request("tmdb", "/search/person", "include_adult=false&language=en-US&query=" + Uri.EscapeDataString(query), ct);
            var list = new JsonArray();
            foreach (var p in Rows(raw["results"]).Where(x => !B(x["adult"])))
            {
                var row = Credit(p, "tmdb");
                row["department"] = p["known_for_department"]?.DeepClone();
                row["known_for"] = Arr(Rows(p["known_for"]).Where(x => !B(x["adult"])).Take(2).Select(x => First(x["title"], x["name"])));
                list.Add(row);
            }

            db.Cache(k, list);
            return list;
        }

        var saved = new Dictionary<string, List<JsonObject>>();
        using (var conn = db.Open())
        {
            using var cmd = conn.CreateCommand();
            cmd.CommandText = "SELECT key,body FROM cache WHERE key GLOB 'episode-directors:*'";
            using var reader = cmd.ExecuteReader();
            while (reader.Read())
            {
                var id = reader.GetString(0).Split(':')[1];
                if (!saved.ContainsKey(id))
                    saved[id] = [];
                saved[id].AddRange(Rows(JsonNode.Parse(reader.GetString(1))));
            }
        }

        var people = new Dictionary<string, JsonObject>();
        var terms = term.Split(' ');
        foreach (var e in db.Entries())
        {
            if (e["metadata"] is not JsonObject m)
                continue;
            var title = First(m["title"], e["original"], e["title"]);
            foreach (var (role, credits) in new[]
            {
                ("Actor", Rows(m["cast"])),
                ("Director", Rows(m["directors"]).Concat(saved.GetValueOrDefault(S(m, "tmdb_id")) ?? [])),
                ("Creator", Rows(m["creators"]))
            }

            )
                foreach (var c in credits)
                {
                    var name = PersonName(S(c, "name"));
                    var words = name.Split(' ');
                    if (!terms.All(t => words.Any(w => w.StartsWith(t, StringComparison.Ordinal))) || !Numeric(S(c, "key")))
                        continue;
                    var id = S(c, "provider") + ":" + S(c, "key");
                    if (!people.TryGetValue(id, out var p))
                    {
                        p = c.DeepClone().AsObject();
                        p["roles"] = new JsonArray();
                        p["known_for"] = new JsonArray();
                        people[id] = p;
                    }

                    var roles = p["roles"]!.AsArray();
                    if (!roles.Any(x => S(x) == role))
                        roles.Add(role);
                    var known = p["known_for"]!.AsArray();
                    if (known.Count < 3 && !known.Any(x => S(x) == title))
                        known.Add(title);
                }
        }

        return Arr(people.Values.OrderBy(x => PersonName(S(x, "name")) != term).ThenBy(x => !PersonName(S(x, "name")).StartsWith(term)).ThenBy(x => S(x, "name")).Take(60));
    }

    static bool Appearance(JsonObject part, string person)
    {
        var tags = (part["appearance_genres"] as JsonArray ?? part["genres"] as JsonArray ?? []).Select(x => S(x).ToLowerInvariant()).ToHashSet();
        var type = S(part, "format").ToLowerInvariant();
        var unscripted = type is "talk show" or "news" or "sports" or "reality" or "variety" or "game show" or "award show" or "panel show" || tags.Overlaps(["10763", "10764", "10767", "news", "reality", "talk", "sports"]);
        var documentary = tags.Overlaps(["99", "documentary"]) || type == "documentary";
        var parts = S(part, "role").ToLowerInvariant().Split(" / ");
        bool Archive(string s) => Regex.IsMatch(s, @"\((archive|archival|stock) (footage|audio|sound|recording)s?\)");
        bool Self(string s) => Regex.IsMatch(s, @"^(?:self|himself|herself|themselves|themself|lui[- ]même|elle[- ]même|él mismo|ella misma|sí mism[oa]|se stesso|se stessa|sich selbst|(?:играет |в роли )?(?:самого себя|саму себя|сам себя|сама себя))\b");
        bool Guest(string s) => Regex.IsMatch(s, @"^(?:(?:special|celebrity|musical|guest) )?(?:guest(?: star)?|host|presenter|contestant|panelist|judge|performer|interviewee|nominee|winner|cameo)(?:\s*\(.*\))?$");
        if (Archive(parts[^1]) && !Self(parts[^1]) && !parts.SkipLast(1).Any(s => Archive(s) || Regex.IsMatch(s, @"\b(voice|narrator)\b")))
            return true;
        bool wasSelf = false;
        foreach (var role in parts)
        {
            if (Archive(role))
                continue;
            if (Regex.IsMatch(role, @"\bnarrat(or|ion)\b"))
                return false;
            bool crew = Regex.IsMatch(role, @"(?:director|writer|producer|actor|actress|screenwriter|filmmaker|composer|editor|cinematographer|creator)(?:\s*\([^)]*\))?$");
            if (wasSelf && (Guest(role) || crew))
                continue;
            wasSelf = Self(role);
            if (wasSelf)
            {
                if (!crew && !unscripted && !documentary && (S(part, "kind") == "movie" || role.Contains("(voice)")) && tags.Overlaps(["12", "14", "16", "18", "27", "28", "35", "37", "53", "80", "878", "9648", "10749", "10751", "10759", "10765", "10768", "drama", "comedy", "animation", "crime", "action", "adventure", "romance", "science fiction", "horror"]) && !Regex.IsMatch(role, @"\b(guest|host|interviewee|presenter)\b"))
                    return false;
                continue;
            }

            if ((role == "" || Norm(role) == Norm(person) || Guest(role)) && (unscripted || documentary && (role == "" || Norm(role) == Norm(person))))
                continue;
            return false;
        }

        return true;
    }

    static JsonArray SortedCredits(IEnumerable<JsonObject> credits, bool acting)
    {
        var unique = new List<JsonObject>();
        foreach (var group in credits.GroupBy(x => (S(x, "kind"), S(x, "key"))))
        {
            var first = group.First();
            var roles = group.Select(x => S(x, "role")).Where(r => r != "").Distinct().ToList();
            if (roles.Count > 0)
                first["role"] = string.Join(" / ", roles);
            if (acting)
                first["appearance"] = group.All(x => B(x["appearance"]));
            unique.Add(first);
        }

        return Arr(acting ? unique.OrderByDescending(x => double.TryParse(S(x, "popularity"), System.Globalization.CultureInfo.InvariantCulture, out var d) ? d : -1).ThenByDescending(x => S(x, "release_date")) : unique.OrderByDescending(x => S(x, "release_date")));
    }

    internal async Task<JsonObject> Person(string provider, string key, bool force, CancellationToken ct)
    {
        if (!Numeric(key) || provider is not ("tmdb" or "tvmaze"))
            throw new BadHttpRequestException("Unknown person.", 404);
        var cacheKey = $"person:{provider}:{key}";
        var saved = Saved(cacheKey);
        if (!force && saved != null)
        {
            if (N(saved["acting_credit_version"]) >= 2) return saved;
            foreach (var credit in Rows(saved["acting"]))
                credit["appearance"] = Appearance(credit, S(saved, "name"));
            saved["acting"] = SortedCredits(Rows(saved["acting"]), true);
            if (Rows(saved["acting"]).All(c => c.ContainsKey("popularity") && (c.ContainsKey("appearance_genres") || c.ContainsKey("format"))))
            {
                saved["acting_credit_version"] = 2;
                db.Cache(cacheKey, saved, db.Stamp(cacheKey));
                return saved;
            }
            if (retryAt.GetValueOrDefault(cacheKey) > Now || provider == "tmdb" && vault.Get("tmdb") == null) return saved;
        }
        try
        {
            var raw = (await Request(provider, provider == "tmdb" ? $"/person/{key}" : $"/people/{key}", provider == "tmdb" ? "append_to_response=combined_credits&language=en-US" : "", ct)).AsObject();
            var name = S(raw, "name");
            JsonObject profile;
            var directing = new List<JsonObject>();
            var acting = new List<JsonObject>();
            if (provider == "tmdb")
            {
                profile = Obj(new { name, photo = Image(raw["profile_path"], "w500"), summary = raw["biography"], birth = raw["birthday"], birthplace = raw["place_of_birth"], death = raw["deathday"], department = raw["known_for_department"], source = $"https://www.themoviedb.org/person/{key}" });
                foreach (var (items, isCast) in new[]
                {
                    (raw["combined_credits"]?["cast"], true),
                    (raw["combined_credits"]?["crew"], false)
                }

                )
                    foreach (var c in Rows(items).Where(x => S(x, "media_type") is "movie" or "tv" && !B(x["adult"])))
                    {
                        if (!isCast && S(c, "job") is not ("Director" or "Series Director"))
                            continue;
                        var row = Tmdb(c, S(c, "media_type"));
                        row["role"] = c[isCast ? "character" : "job"]?.DeepClone();
                        if (isCast)
                        {
                            row["popularity"] = c["popularity"]?.DeepClone();
                            row["appearance_genres"] = c["genre_ids"]?.DeepClone();
                            row["appearance"] = Appearance(row, name);
                            acting.Add(row);
                        }
                        else
                            directing.Add(row);
                    }
            }
            else
            {
                profile = Obj(new { name, photo = raw["image"]?["medium"], photo_original = raw["image"]?["original"], birth = raw["birthday"], death = raw["deathday"], source = raw["url"] });
                foreach (var (path, isCast) in new[]
                {
                    ("castcredits", true),
                    ("crewcredits", false)
                }

                )
                    foreach (var c in Rows(await Request(provider, $"/people/{key}/{path}", "embed=show", ct)))
                    {
                        if (c["_embedded"]?["show"] is not JsonObject show || !isCast && !S(c, "type").Contains("director", StringComparison.OrdinalIgnoreCase))
                            continue;
                        var row = Tv(show);
                        row["popularity"] = show["weight"]?.DeepClone();
                        row["appearance"] = Appearance(row, name);
                        (isCast ? acting : directing).Add(row);
                    }
            }

            profile["acting"] = SortedCredits(acting, true);
            profile["directing"] = SortedCredits(directing, false);
            profile["acting_credit_version"] = 2;
            db.Cache(cacheKey, profile);
            return profile;
        }
        catch (Exception ex) when (CatalogFailure(ex) && saved != null && !force && !ct.IsCancellationRequested)
        {
            retryAt[cacheKey] = Now + 600;
            return saved;
        }
    }

    internal async Task<JsonObject> PersonView(string provider, string key, bool force, CancellationToken ct)
    {
        var p = await Person(provider, key, force, ct);
        var entries = db.Entries();
        foreach (var role in new[]
        {
            "acting",
            "directing"
        }

        )
            p[role] = Arr(Rows(p[role]).Select(x => Mark(x, entries)));
        return p;
    }
}
