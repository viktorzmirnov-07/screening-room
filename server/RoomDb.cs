using System.Text.Json.Nodes;
using Microsoft.Data.Sqlite;
using static FeatureJson;

public sealed class RoomDb(string root)
{
    public string Root { get; } = Path.GetFullPath(root);
    public void Initialize()
    {
        Directory.CreateDirectory(Root);
        var path = Path.Combine(Root, "library.sqlite");
        var isNew = !File.Exists(path);
        using var db = new SqliteConnection(new SqliteConnectionStringBuilder
        {
            DataSource = path, Mode = SqliteOpenMode.ReadWriteCreate, DefaultTimeout = 15
        }.ToString());
        db.Open();
        if (isNew)
        {
            using var mode = Command(db, null, "PRAGMA journal_mode=WAL");
            mode.ExecuteScalar();
        }
        using var tx = db.BeginTransaction();
        using var schema = Command(db, tx, """
            CREATE TABLE IF NOT EXISTS titles (
                id INTEGER PRIMARY KEY, title TEXT NOT NULL, original TEXT NOT NULL DEFAULT '',
                identity TEXT NOT NULL UNIQUE, year INTEGER, kind TEXT NOT NULL, status TEXT NOT NULL,
                watched_on TEXT, season INTEGER, episode INTEGER, audio TEXT NOT NULL DEFAULT '',
                rating INTEGER, notes TEXT NOT NULL DEFAULT '', import_note TEXT NOT NULL DEFAULT '',
                franchise TEXT NOT NULL DEFAULT '', rezka_url TEXT NOT NULL DEFAULT '', status_date TEXT,
                metadata TEXT NOT NULL DEFAULT '{}', taste_excluded INTEGER NOT NULL DEFAULT 0
            );
            CREATE TABLE IF NOT EXISTS cache (
                key TEXT PRIMARY KEY, body TEXT NOT NULL, timestamp INTEGER NOT NULL
            );
            """);
        schema.ExecuteNonQuery();
        // These optional columns were introduced in earlier versions of the local library.
        var columns = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
        using (var list = Command(db, tx, "SELECT name FROM pragma_table_info('titles')"))
        using (var reader = list.ExecuteReader())
            while (reader.Read()) columns.Add(reader.GetString(0));
        foreach (var (name, definition) in new[] {
            ("status_date", "TEXT"), ("taste_excluded", "INTEGER NOT NULL DEFAULT 0"),
            ("franchise", "TEXT NOT NULL DEFAULT ''"), ("rezka_url", "TEXT NOT NULL DEFAULT ''") })
        {
            if (columns.Contains(name)) continue;
            using var upgrade = Command(db, tx, $"ALTER TABLE titles ADD COLUMN {name} {definition}");
            upgrade.ExecuteNonQuery();
        }
        tx.Commit();
    }

    public SqliteConnection Open()
    {
        var connection = new SqliteConnection(new SqliteConnectionStringBuilder
        {
            DataSource = Path.Combine(Root, "library.sqlite"),
            Mode = SqliteOpenMode.ReadWrite,
            DefaultTimeout = 15
        }.ToString());
        connection.Open();
        return connection;
    }

    internal static List<JsonObject> Read(SqliteConnection db, SqliteTransaction? tx = null, long? id = null)
    {
        using var cmd = Command(db, tx, "SELECT * FROM titles WHERE $id IS NULL OR id=$id ORDER BY watched_on DESC,id", ("$id", id));
        using var reader = cmd.ExecuteReader();
        var entries = new List<JsonObject>();
        while (reader.Read())
        {
            var entry = new JsonObject();
            for (int i = 0; i < reader.FieldCount; i++)
            {
                var name = reader.GetName(i);
                if (name == "identity") continue;
                entry[name] = reader.GetValue(i) switch
                {
                    DBNull => null,
                    long n => JsonValue.Create(n),
                    string s when name == "metadata" => JsonNode.Parse(s),
                    string s => JsonValue.Create(s),
                    _ => throw new InvalidDataException("Unexpected library column: " + name)
                };
            }
            entries.Add(entry);
        }
        return entries;
    }
    public List<JsonObject> Entries() { using var db = Open(); return Read(db); }
    public JsonObject? Entry(long id) { using var db = Open(); return Read(db, id: id).FirstOrDefault(); }
    public JsonNode? Cached(string key)
    {
        using var db = Open();
        using var command = Command(db, null, "SELECT body FROM cache WHERE key=$key", ("$key", key));
        return command.ExecuteScalar() is string json ? JsonNode.Parse(json) : null;
    }
    public long Stamp(string key)
    {
        using var db = Open();
        using var command = Command(db, null, "SELECT timestamp FROM cache WHERE key=$key", ("$key", key));
        return command.ExecuteScalar() is long stamp ? stamp : 0;
    }
    public void Cache(string key, JsonNode body, long? stamp = null)
    {
        using var db = Open();
        using var cmd = Command(db, null, "INSERT INTO cache(key,body,timestamp) VALUES($key,$body,$stamp) ON CONFLICT(key) DO UPDATE SET body=excluded.body,timestamp=excluded.timestamp",
            ("$key", key), ("$body", body.ToJsonString()), ("$stamp", stamp ?? Now));
        cmd.ExecuteNonQuery();
    }

    internal static Dictionary<string, string> ProviderIds(JsonNode? title)
    {
        var ids = new Dictionary<string, string>();
        if (S(title, "provider") is { Length: > 0 } provider && S(title, "key") is { Length: > 0 } key) ids[provider] = key;
        if (S(title, "tmdb_id") is { Length: > 0 } tmdb) ids["tmdb"] = tmdb;
        return ids;
    }
    static HashSet<string> Names(params string[] names) => names.Where(n => n.Length > 0)
        .SelectMany(n => n.Split(" / ").Append(n)).Select(Norm).Where(n => n.Length > 0).ToHashSet();
    public static JsonObject? Match(JsonObject part, IEnumerable<JsonObject> entries)
    {
        var ids = ProviderIds(part);
        var names = Names(S(part, "title"), S(part, "original_title"));
        var fallback = new List<JsonObject>();
        foreach (var entry in entries)
        {
            if (S(part, "library_id") == S(entry, "id")) return entry;
            if (S(entry, "kind") != S(part, "kind") && !(S(part, "kind") == "movie" && S(entry, "kind") == "other")) continue;
            if (S(part, "rezka_url") is { Length: > 0 } link && S(entry, "rezka_url") == link) return entry;
            var meta = entry["metadata"];
            var other = ProviderIds(meta);
            var common = ids.Keys.Intersect(other.Keys).ToList();
            if (common.Any(k => ids[k] == other[k])) return entry;
            if (common.Count == 0 && S(part, "year") == First(S(entry, "year"), S(meta, "year")) &&
                names.Overlaps(Names(S(entry, "title"), S(entry, "original"), S(meta, "title"), S(meta, "original_title")))) fallback.Add(entry);
        }
        return fallback.Count == 1 ? fallback[0] : null;
    }
}
