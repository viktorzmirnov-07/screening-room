using System.Text.Json;
using Microsoft.Data.Sqlite;
using Microsoft.Extensions.FileProviders;

var builder = WebApplication.CreateBuilder(args);
var root = builder.Environment.ContentRootPath;
var managed = builder.Configuration.GetValue("Managed", false);
var port = managed ? builder.Configuration.GetValue("Port", 8095) : builder.Configuration.GetValue("PreviewPort", 8105);
var userData = Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData);
var data = builder.Configuration["DataDir"] ?? (managed && File.Exists(Path.Combine(root, "library.sqlite"))
    ? root : Path.Combine(userData, managed ? "ScreeningRoom" : "ScreeningRoomPreview", "data"));
var hubRoot = builder.Configuration["HubRoot"] ?? builder.Configuration["APP_MANAGER_DATA_DIR"] ??
    Path.Combine(userData, "AppManager");
var access = new HostAccess(managed, hubRoot, port, builder.Configuration["APP_MANAGER_KEY_FILE"],
    builder.Configuration.GetValue("APP_MANAGER_PORT", 8092));
if (!managed && builder.Configuration["PreviewSource"] is { Length: > 0 } source)
    PreviewHost.Initialize(source, data);
var room = new RoomDb(data);
room.Initialize();
builder.WebHost.ConfigureKestrel(k => { k.Listen(System.Net.IPAddress.Loopback, port); k.Limits.MaxRequestBodySize = 2 * 1024 * 1024; });
builder.Services.AddSingleton(access);
builder.Services.AddSingleton(room);
builder.Services.AddSingleton<Vault>();
builder.Services.AddSingleton<CatalogService>();
builder.Services.AddHttpClient();
builder.Services.AddHostedService<CatalogRatingsWorker>();
builder.Logging.AddFilter("System.Net.Http.HttpClient", LogLevel.Warning);
var app = builder.Build();
app.UsePathBase("/screening");
app.UseRouting();
app.Use(async (ctx, next) =>
{
    ctx.Response.Headers["X-Content-Type-Options"] = "nosniff";
    ctx.Response.Headers["Referrer-Policy"] = "same-origin";
    ctx.Response.Headers.CacheControl = "private, no-cache";
    try { await access.Authenticate(ctx, next); }
    catch (OperationCanceledException) when (ctx.RequestAborted.IsCancellationRequested) { }
    catch (Exception e) when (!ctx.Response.HasStarted)
    {
        var (code, message) = e switch
        {
            BadHttpRequestException ex => (ex.StatusCode, ex.Message),
            ArgumentException or FormatException => (400, e.Message),
            JsonException => (400, "Invalid JSON request."),
            KeyNotFoundException => (404, "Record not found."),
            SqliteException { SqliteErrorCode: 19 } => (409, "This title is already saved."),
            HttpRequestException or TaskCanceledException => (502, "The provider could not complete this request."),
            _ => (500, "Something went wrong while processing the request.")
        };
        if (code == 500) app.Logger.LogError("Request to {Path} failed: {Type} at {Stack}", ctx.Request.Path, e.GetType().Name, e.StackTrace);
        ctx.Response.StatusCode = code;
        await ctx.Response.WriteAsJsonAsync(new { error = message });
    }
});
var dist = managed ? Path.Combine(AppContext.BaseDirectory, "wwwroot") : Path.Combine(root, "client", "dist");
if (!File.Exists(Path.Combine(dist, "index.html")))
    throw new FileNotFoundException("The built Screening Room client was not found in the static files directory.");
app.UseStaticFiles(new StaticFileOptions { FileProvider = new PhysicalFileProvider(dist) });
LibraryApi.Map(app);
CatalogApi.Map(app);
FeaturesApi.Map(app);
app.MapFallback(async ctx =>
{
    if (ctx.Request.Method != "GET" || ctx.Request.Path.StartsWithSegments("/api") || ctx.Request.Path.StartsWithSegments("/media") ||
        Path.HasExtension(ctx.Request.Path.Value)) { ctx.Response.StatusCode = 404; return; }
    ctx.Response.ContentType = "text/html; charset=utf-8";
    await ctx.Response.SendFileAsync(Path.Combine(dist, "index.html"));
});
app.Run();
