using Microsoft.Data.Sqlite;

internal static class PreviewHost
{
    public static void Initialize(string source, string target)
    {
        if (Path.GetFullPath(source).TrimEnd('\\').Equals(Path.GetFullPath(target).TrimEnd('\\'), StringComparison.OrdinalIgnoreCase))
            throw new InvalidOperationException("Choose a separate preview data directory.");
        Directory.CreateDirectory(target);
        using var guard = File.Open(Path.Combine(target, "snapshot.lock"), FileMode.OpenOrCreate, FileAccess.ReadWrite, FileShare.None);
        foreach (var name in new[] { "library.sqlite", "imdb.sqlite" })
        {
            var path = Path.Combine(target, name);
            if (File.Exists(path) || !File.Exists(Path.Combine(source, name))) continue;
            var temp = path + ".snapshot";
            File.Delete(temp);
            using (var original = Database(Path.Combine(source, name), SqliteOpenMode.ReadOnly))
            using (var copy = Database(temp, SqliteOpenMode.ReadWriteCreate))
                original.BackupDatabase(copy);
            File.Move(temp, path);
        }
        // Seed the encrypted connection file and posters once. Subsequent preview changes are independent.
        var marker = Path.Combine(target, ".seeded");
        if (File.Exists(marker)) return;
        foreach (var name in new[] { "connections.dat", "aliases.txt", "franchise_catalog.txt" })
        {
            var file = Path.Combine(source, name);
            if (File.Exists(file) && !File.Exists(Path.Combine(target, name))) File.Copy(file, Path.Combine(target, name));
        }
        var artwork = Path.Combine(source, "artwork-cache");
        if (Directory.Exists(artwork))
            foreach (var path in Directory.EnumerateFiles(artwork, "*", SearchOption.AllDirectories))
            {
                var copy = Path.Combine(target, Path.GetRelativePath(source, path));
                Directory.CreateDirectory(Path.GetDirectoryName(copy)!);
                if (!File.Exists(copy)) File.Copy(path, copy);
            }
        File.WriteAllText(marker, DateTimeOffset.UtcNow.ToString("O"));
    }

    static SqliteConnection Database(string path, SqliteOpenMode mode)
    {
        var db = new SqliteConnection(new SqliteConnectionStringBuilder { DataSource = path, Mode = mode, Pooling = false }.ToString());
        db.Open();
        return db;
    }
}
