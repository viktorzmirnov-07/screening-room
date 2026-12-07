using System.Diagnostics;
using System.Text.Json;
using System.Text.Json.Nodes;
using System.Text.RegularExpressions;
using static FeatureJson;

public static class RezkaApi
{
    private static readonly SemaphoreSlim Slots = new(2);
    private static readonly Regex Page = new(@"^/(series|films|animation|cartoons)/[a-z0-9-]+/\d+-[a-z0-9-]+\.html$", RegexOptions.IgnoreCase);
    public static string ValidUrl(string? value)
    {
        if (string.IsNullOrWhiteSpace(value)) return "";
        if (value.Length > 400 || !Uri.TryCreate(value.Trim(), UriKind.Absolute, out var uri) ||
            uri.Scheme != "https" || uri.Authority != "rezka.ag" || uri.UserInfo != "" || !Page.IsMatch(uri.AbsolutePath))
            throw new ArgumentException("Enter a public https://rezka.ag title page URL.");
        return "https://rezka.ag" + uri.AbsolutePath;
    }
    public static string Link(JsonObject entry) => First(S(entry, "rezka_url"),
        S(entry["metadata"], "provider") == "tvmaze" && S(entry["metadata"], "key") == "118" ?
            "https://rezka.ag/series/drama/1752-doktor-haus-2004-latest.html" : "");

    public static void Map(WebApplication app)
    {
        app.MapPost("/api/rezka", async (RoomDb db, IWebHostEnvironment env, JsonObject body, CancellationToken ct) =>
        {
            var url = ValidUrl(S(body, "url"));
            if (url == "") throw Fail("Enter a public Rezka title page URL.");
            return await Check(db, env.ContentRootPath, url, true, ct);
        });
        app.MapPost("/api/titles/{id:long}/rezka", async (long id, RoomDb db, IWebHostEnvironment env, CancellationToken ct) =>
        {
            var url = Link(db.Entry(id) ?? throw Fail("Title not found.", 404));
            if (url == "") throw Fail("Save a Rezka URL in Edit title first.");
            return await Check(db, env.ContentRootPath, ValidUrl(url), true, ct);
        });
    }

    public static async Task<JsonObject> Check(RoomDb db, string scriptsRoot, string url, bool force, CancellationToken ct)
    {
        await Slots.WaitAsync(ct);
        try
        {
            var attempt = "rezka-attempt:" + url;
            var saved = "rezka:" + url;
            var latest = db.Cached(attempt) as JsonObject;
            var stamp = db.Stamp(attempt);
            if (!force && latest is not null && Now - stamp < 86400)
            {
                var result = (S(latest, "status") == "ok" ? db.Cached(saved) : null) as JsonObject ?? latest;
                result["checked_at"] = stamp; result["cached"] = true;
                return result;
            }
            var check = await Browse(scriptsRoot, url, ct);
            var updated = Now;
            check["url"] = url;
            check["checked_at"] = updated;
            db.Cache(attempt, Obj(new { status = S(check, "status"), url }), updated);
            if (S(check, "status") == "ok") db.Cache(saved, check, updated);
            return check;
        }
        finally { Slots.Release(); }
    }

    private static async Task<JsonObject> Browse(string root, string url, CancellationToken ct)
    {
        using var proc = new Process();
        proc.StartInfo = new ProcessStartInfo("node")
        {
            WorkingDirectory = root,
            UseShellExecute = false,
            CreateNoWindow = true,
            RedirectStandardOutput = true,
            RedirectStandardError = true,
            StandardOutputEncoding = System.Text.Encoding.UTF8
        };
        proc.StartInfo.ArgumentList.Add(Path.Combine(root, "rezka.cjs"));
        proc.StartInfo.ArgumentList.Add(url);
        using var timeout = CancellationTokenSource.CreateLinkedTokenSource(ct);
        timeout.CancelAfter(TimeSpan.FromSeconds(22));
        bool started = false;
        try
        {
            started = proc.Start();
            var output = proc.StandardOutput.ReadToEndAsync(timeout.Token);
            var error = proc.StandardError.ReadToEndAsync(timeout.Token);
            await Task.WhenAll(output, error, proc.WaitForExitAsync(timeout.Token));
            if (proc.ExitCode == 0 && JsonNode.Parse(await output) is JsonObject result) return result;
        }
        catch (Exception ex) when (ex is IOException or JsonException or System.ComponentModel.Win32Exception or OperationCanceledException)
        { ct.ThrowIfCancellationRequested(); }
        finally { if (started && !proc.HasExited) proc.Kill(entireProcessTree: true); }
        return Obj(new { status = "unreachable", url });
    }
}
