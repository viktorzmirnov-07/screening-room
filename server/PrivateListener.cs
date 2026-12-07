using System.Net;
using Microsoft.AspNetCore.Server.Kestrel.Core;

internal sealed class PrivateListener
{
    private readonly int port;
    private readonly int? proxyPort;
    private readonly Uri? privateOrigin;

    public PrivateListener(int port, int? proxyPort, string? privateOrigin)
    {
        this.port = port;
        this.proxyPort = proxyPort;
        if (proxyPort is null && string.IsNullOrWhiteSpace(privateOrigin)) return;
        if (proxyPort is null or <= 0 or > 65535 || proxyPort == port ||
            !Uri.TryCreate(privateOrigin, UriKind.Absolute, out var origin) || origin.Scheme != "https" ||
            !origin.Host.EndsWith(".ts.net", StringComparison.OrdinalIgnoreCase) ||
            origin.UserInfo.Length > 0 || origin.PathAndQuery != "/" || origin.Fragment.Length > 0)
            throw new InvalidDataException("Configure a separate loopback ProxyPort and an HTTPS tailnet PrivateOrigin.");
        this.privateOrigin = origin;
    }

    public void Bind(KestrelServerOptions options)
    {
        options.Listen(IPAddress.Loopback, port);
        if (proxyPort is int proxy) options.Listen(IPAddress.Loopback, proxy);
    }

    public bool IsLocal(HttpContext ctx) => IsLoopback(ctx) && ctx.Connection.LocalPort == port &&
        ctx.Request.Host.Host is "localhost" or "127.0.0.1" && ctx.Request.Host.Port == port;

    private static bool IsLoopback(HttpContext ctx) =>
        ctx.Connection.RemoteIpAddress is { } peer && IPAddress.IsLoopback(peer) &&
        ctx.Connection.LocalIpAddress is { } local && IPAddress.IsLoopback(local);

    public bool Allows(HttpContext ctx)
    {
        var req = ctx.Request;
        string expected;
        if (IsLocal(ctx)) expected = $"http://{req.Host}";
        else if (privateOrigin is not null && ctx.Connection.LocalPort == proxyPort && IsLoopback(ctx) &&
                 (string.Equals(req.Host.Value, privateOrigin.Authority, StringComparison.OrdinalIgnoreCase) ||
                  req.Host.Host is "localhost" or "127.0.0.1" && req.Host.Port == proxyPort))
        {
            expected = privateOrigin.GetLeftPart(UriPartial.Authority);
            req.Scheme = privateOrigin.Scheme;
            req.Host = HostString.FromUriComponent(privateOrigin);
        }
        else return false;
        return HttpMethods.IsGet(req.Method) || HttpMethods.IsHead(req.Method) ||
            string.Equals(req.Headers.Origin.ToString(), expected, StringComparison.OrdinalIgnoreCase);
    }
}
