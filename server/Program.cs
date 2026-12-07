using System.Text.Json;
using Microsoft.Data.Sqlite;
using Microsoft.Extensions.FileProviders;

var builder = WebApplication.CreateBuilder(args);
var root = builder.Environment.ContentRootPath;
var preview = builder.Configuration.GetValue("Preview", false) ||
    builder.Configuration["PreviewPort"] is not null || builder.Configuration["PreviewSource"] is not null;
var port = preview ? builder.Configuration.GetValue("PreviewPort", 8105) : builder.Configuration.GetValue("Port", 8095);
var userData = Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData);
var data = builder.Configuration["DataDir"] ?? (!preview && File.Exists(Path.Combine(root, "library.sqlite"))
    ? root : Path.Combine(userData, preview ? "ScreeningRoomPreview" : "ScreeningRoom", "data"));
var listener = new PrivateListener(port, builder.Configuration.GetValue<int?>("ProxyPort"), builder.Configuration["PrivateOrigin"]);
var access = new HostAccess(preview, listener);
if (preview && builder.Configuration["PreviewSource"] is { Length: > 0 } source)
    PreviewHost.Initialize(source, data);
var room = new RoomDb(data);
room.Initialize();
builder.WebHost.ConfigureKestrel(options =>
{
    listener.Bind(options);
    options.Limits.MaxRequestBodySize = 2 * 1024 * 1024;
});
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
var dist = Path.Combine(AppContext.BaseDirectory, "wwwroot");
if (!File.Exists(Path.Combine(dist, "index.html"))) dist = Path.Combine(root, "client", "dist");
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
