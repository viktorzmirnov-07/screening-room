using System.Security.Cryptography;
using System.Text;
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

    public static async Task Authenticate(HttpContext ctx, RequestDelegate next, string hubRoot, int hubPort)
    {
        var req = ctx.Request;
        var host = req.Host;
        if (req.Path == "/health" && HttpMethods.IsGet(req.Method)) { await ctx.Response.WriteAsJsonAsync(new { ok = true, app = "screening-room-preview" }); return; }
        var origin = "http://" + host;
        if (req.Method is not ("GET" or "HEAD") && req.Headers.Origin.ToString() != origin)
        { ctx.Response.StatusCode = 403; await ctx.Response.WriteAsJsonAsync(new { error = "Open this action in the preview." }); return; }
        var token = req.Cookies["hub_session"];
        if (token is { Length: > 0 and <= 128 })
        {
            using var auth = Database(Path.Combine(hubRoot, "auth.sqlite"), SqliteOpenMode.ReadOnly);
            using var cmd = auth.CreateCommand();
            cmd.CommandText = "SELECT 1 FROM sessions WHERE token=$token AND expires>unixepoch() AND (SELECT value FROM settings WHERE key='must_change')='0'";
            cmd.Parameters.AddWithValue("$token", Convert.ToHexStringLower(SHA256.HashData(Encoding.UTF8.GetBytes(token))));
            if (cmd.ExecuteScalar() != null) { await next(ctx); return; }
        }
        ctx.Response.StatusCode = 401;
        if (req.Path.StartsWithSegments("/api")) await ctx.Response.WriteAsJsonAsync(new { error = "Sign in to App Manager on this PC to open the preview." });
        else
        {
            ctx.Response.ContentType = "text/html; charset=utf-8";
            await ctx.Response.WriteAsync($"<!doctype html><meta charset=utf-8><title>Screening Room preview</title><body style='font:18px Segoe UI;background:#15171a;color:white;padding:4vw'><h1>Screening Room preview</h1><p>Sign in to App Manager, then reload this page.</p><a style='color:white' href='http://{host.Host}:{hubPort}/' target='_blank' rel='noopener'>Open App Manager</a>");
        }
    }
}
