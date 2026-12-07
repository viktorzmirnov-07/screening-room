using System.Diagnostics;
using System.Net;
using System.Net.Http.Json;
using System.Net.Sockets;
using System.Text.Json.Nodes;
using Microsoft.Data.Sqlite;
using Xunit;

namespace ScreeningRoom.Tests;

public sealed class PreviewFixture : IAsyncLifetime
{
    private readonly string root = Directory.CreateTempSubdirectory("screening-tests-").FullName;
    private readonly Process child = new();
    private Task<string>? output;
    private Task<string>? errors;
    private bool started;

    private string Source => Path.Combine(root, "source");
    private string Snapshot => Path.Combine(root, "preview");
    public const string PrivateOrigin = "https://fixture.example.ts.net:8445";
    public Uri ProxyAddress { get; private set; } = null!;
    public HttpClient Client { get; } = new(new HttpClientHandler { UseCookies = false });

    public async Task InitializeAsync()
    {
        Directory.CreateDirectory(Path.Combine(Source, "client", "dist"));
        File.WriteAllText(Path.Combine(Source, "client", "dist", "index.html"), "<title>Synthetic Screening Room</title>");
        File.WriteAllText(Path.Combine(Source, "aliases.txt"), "Тест|Fixture Test");
        Execute(Source, "library.sqlite", """
            CREATE TABLE titles (
                id INTEGER PRIMARY KEY, title TEXT NOT NULL, original TEXT NOT NULL DEFAULT '',
                identity TEXT NOT NULL UNIQUE, year INTEGER, kind TEXT NOT NULL, status TEXT NOT NULL,
                watched_on TEXT, season INTEGER, episode INTEGER, audio TEXT NOT NULL DEFAULT '',
                rating INTEGER, notes TEXT NOT NULL DEFAULT '', import_note TEXT NOT NULL DEFAULT '',
                franchise TEXT NOT NULL DEFAULT '', rezka_url TEXT NOT NULL DEFAULT '',
                status_date TEXT, metadata TEXT NOT NULL DEFAULT '{}', taste_excluded INTEGER NOT NULL DEFAULT 0
            );
            CREATE TABLE cache (key TEXT PRIMARY KEY, body TEXT NOT NULL, timestamp INTEGER NOT NULL);
            INSERT INTO cache VALUES (
                'recommendations:history:v1',
                '{"items":[{"kind":"movie","provider":"tmdb","key":"999","title":"An archived pick","year":2020,"reason":"Similar to Fixture One","history_ids":[1],"picked_at":1000}],"request_ids":["completed-fixture-request"],"updated":1000}',
                1000
            );
            INSERT INTO cache VALUES ('title-locale:ru:movie:999','{"name":"Архивный фильм"}',1000);
            INSERT INTO titles(id,title,identity,kind,status,rating) VALUES
                (1,'Fixture One','movie|fixture one|','movie','watched',10),
                (2,'Fixture Two','movie|fixture two|','movie','watched',7),
                (3,'Fixture Three','tv|fixture three|','tv','watching',8);
            """);
        Execute(Source, "imdb.sqlite", "CREATE TABLE fixture(id INTEGER)");
        using var socket = new TcpListener(IPAddress.Loopback, 0);
        socket.Start();
        var port = ((IPEndPoint)socket.LocalEndpoint).Port;
        using var proxySocket = new TcpListener(IPAddress.Loopback, 0);
        proxySocket.Start();
        var proxyPort = ((IPEndPoint)proxySocket.LocalEndpoint).Port;
        ProxyAddress = new Uri($"http://127.0.0.1:{proxyPort}");
        proxySocket.Stop();
        socket.Stop();
        Client.BaseAddress = new Uri($"http://127.0.0.1:{port}");
        Client.Timeout = TimeSpan.FromSeconds(15);

        child.StartInfo = new ProcessStartInfo("dotnet")
        {
            WorkingDirectory = Source,
            UseShellExecute = false,
            CreateNoWindow = true,
            RedirectStandardOutput = true,
            RedirectStandardError = true
        };
        var testAssembly = typeof(PreviewFixture).Assembly.Location;
        foreach (var arg in new[] {
            "exec", "--runtimeconfig", Path.ChangeExtension(testAssembly, ".runtimeconfig.json"),
            "--depsfile", Path.ChangeExtension(testAssembly, ".deps.json"), typeof(RoomDb).Assembly.Location,
            "--contentRoot", Source, "--PreviewSource", Source, "--DataDir", Snapshot, "--PreviewPort", port.ToString(),
            "--ProxyPort", proxyPort.ToString(), "--PrivateOrigin", PrivateOrigin
        }) child.StartInfo.ArgumentList.Add(arg);
        child.StartInfo.Environment.Remove("OPENAI_API_KEY");
        child.StartInfo.Environment.Remove("TMDB_READ_TOKEN");
        started = child.Start();
        output = child.StandardOutput.ReadToEndAsync();
        errors = child.StandardError.ReadToEndAsync();

        var deadline = Stopwatch.StartNew();
        while (deadline.Elapsed < TimeSpan.FromSeconds(20))
        {
            if (child.HasExited)
                throw new InvalidOperationException("The fixture host exited. " + await output + await errors);
            try
            {
                using var health = await Client.GetAsync("/screening/health");
                if (health.IsSuccessStatusCode) return;
            }
            catch (HttpRequestException) { }
            await Task.Delay(75);
        }
        throw new TimeoutException("The fixture host did not become ready.");
    }

    private static void Execute(string folder, string file, string sql)
    {
        using var db = new SqliteConnection(new SqliteConnectionStringBuilder {
            DataSource = Path.Combine(folder, file), Pooling = false
        }.ToString());
        db.Open();
        using var command = db.CreateCommand();
        command.CommandText = sql;
        command.ExecuteNonQuery();
    }

    public int SourceTitleCount()
    {
        using var db = new SqliteConnection(new SqliteConnectionStringBuilder {
            DataSource = Path.Combine(Source, "library.sqlite"), Mode = SqliteOpenMode.ReadOnly, Pooling = false
        }.ToString());
        db.Open();
        using var command = db.CreateCommand();
        command.CommandText = "SELECT COUNT(*) FROM titles";
        return Convert.ToInt32(command.ExecuteScalar());
    }

    public async Task<(HttpStatusCode Code, JsonNode? Json)> Api(
        string path, HttpMethod? method = null, object? body = null, string? origin = "same")
    {
        using var request = new HttpRequestMessage(method ?? HttpMethod.Get, "/screening/api/" + path);
        if (body is not null) request.Content = JsonContent.Create(body);
        if (origin is not null) request.Headers.Add("Origin", origin == "same" ? Client.BaseAddress!.GetLeftPart(UriPartial.Authority) : origin);
        using var result = await Client.SendAsync(request);
        var text = await result.Content.ReadAsStringAsync();
        var json = result.Content.Headers.ContentType?.MediaType == "application/json" && text.Length != 0 ? JsonNode.Parse(text) : null;
        return (result.StatusCode, json);
    }

    public async Task<string> Page(string path)
    {
        using var request = new HttpRequestMessage(HttpMethod.Get, path);
        using var response = await Client.SendAsync(request);
        response.EnsureSuccessStatusCode();
        return await response.Content.ReadAsStringAsync();
    }

    public async Task DisposeAsync()
    {
        Client.Dispose();
        if (started && !child.HasExited) child.Kill(entireProcessTree: true);
        if (started) await child.WaitForExitAsync();
        if (output is not null && errors is not null) await Task.WhenAll(output, errors);
        child.Dispose();
        Directory.Delete(root, recursive: true);
    }
}
