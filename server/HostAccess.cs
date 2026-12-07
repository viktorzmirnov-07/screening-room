internal sealed class HostAccess(bool preview, PrivateListener listener)
{
    public bool IsPreview => preview;
    public bool LocalSetup(HttpRequest request) => listener.IsLocal(request.HttpContext);

    public async Task Authenticate(HttpContext ctx, RequestDelegate next)
    {
        if (!listener.Allows(ctx))
        {
            ctx.Response.StatusCode = StatusCodes.Status403Forbidden;
            return;
        }
        if (ctx.Request.Path == "/health" && HttpMethods.IsGet(ctx.Request.Method))
        {
            await ctx.Response.WriteAsJsonAsync(new { ok = true, app = preview ? "screening-room-preview" : "screening-room" });
            return;
        }
        if (!ctx.Request.PathBase.HasValue && ctx.Request.Path == "/")
        {
            ctx.Response.Redirect("/screening/");
            return;
        }
        await next(ctx);
    }
}
