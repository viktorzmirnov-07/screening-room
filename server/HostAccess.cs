using System.Net;
using System.Security.Cryptography;
using System.Text;

internal sealed class HostAccess
{
    readonly byte[]? hubKey;
    readonly string hubRoot;
    readonly int port;
    readonly int hubPort;
    public bool IsPreview => hubKey is null;

    public HostAccess(bool managed, string hubRoot, int port, string? keyFile, int hubPort)
    {
        this.hubRoot = hubRoot;
        this.hubPort = hubPort;
        this.port = port;
        if (!managed) return;
        hubKey = Encoding.UTF8.GetBytes(File.ReadAllText(keyFile ?? Path.Combine(hubRoot, "internal.key")).Trim());
        if (hubKey.Length == 0) throw new InvalidDataException("App Manager's internal key is missing.");
    }

    public bool LocalSetup(HttpRequest request)
    {
        var host = request.Headers["X-Screening-Hub-Host"].ToString();
        return IsPreview || host == $"127.0.0.1:{hubPort}" || host == $"localhost:{hubPort}";
    }

    public async Task Authenticate(HttpContext ctx, RequestDelegate next)
    {
        var req = ctx.Request;
        if (req.Host.Host is not ("127.0.0.1" or "localhost") || req.Host.Port != port ||
            ctx.Connection.RemoteIpAddress is not { } ip || !IPAddress.IsLoopback(ip))
        {
            ctx.Response.StatusCode = StatusCodes.Status403Forbidden;
            return;
        }
        if (hubKey is null)
        {
            await PreviewHost.Authenticate(ctx, next, hubRoot, hubPort);
            return;
        }
        var supplied = Encoding.UTF8.GetBytes(req.Headers["X-Hub-Internal-Key"].ToString());
        if (!CryptographicOperations.FixedTimeEquals(supplied, hubKey) ||
            (req.Method is not ("GET" or "HEAD") && req.Headers.Origin.ToString() != $"http://127.0.0.1:{port}"))
        {
            ctx.Response.StatusCode = StatusCodes.Status403Forbidden;
            return;
        }
        if (req.Path == "/health" && HttpMethods.IsGet(req.Method))
        {
            await ctx.Response.WriteAsJsonAsync(new { ok = true, app = "screening-room" });
            return;
        }
        await next(ctx);
    }
}
