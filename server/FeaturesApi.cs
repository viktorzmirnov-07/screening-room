using System.Net.Http.Headers;
using System.Text;
using System.Text.Encodings.Web;
using System.Text.Json;
using System.Text.Json.Nodes;
using System.Text.RegularExpressions;
using Microsoft.Data.Sqlite;

public static class FeaturesApi
{
    public static void Map(WebApplication app)
    {
        TournamentApi.Map(app);
        RecommendationApi.Map(app);
        ResearchApi.Map(app);
        RezkaApi.Map(app);
    }
}

internal static class FeatureJson
{
    public static readonly JsonSerializerOptions Options = new() { Encoder = JavaScriptEncoder.UnsafeRelaxedJsonEscaping };
    public static long Now => DateTimeOffset.UtcNow.ToUnixTimeSeconds();
    public static string Today => DateTime.Today.ToString("yyyy-MM-dd");
    public static string S(JsonNode? value, string key) => value?[key]?.ToString() ?? "";
    public static long? Number(JsonNode? value) => value is JsonValue v && v.GetValueKind() == JsonValueKind.Number &&
        long.TryParse(v.ToString(), out var n) ? n : null;
    public static long? N(JsonNode? value, string key) => Number(value?[key]);
    public static IEnumerable<JsonObject> Rows(JsonNode? value) => value is JsonArray a ? a.OfType<JsonObject>() : [];
    public static JsonArray ArrayOf<T>(IEnumerable<T> items) => JsonSerializer.SerializeToNode(items, Options)!.AsArray();
    public static JsonObject Obj(object data) => JsonSerializer.SerializeToNode(data, Options)!.AsObject();
    public static string First(params string[] parts) => parts.FirstOrDefault(p => !string.IsNullOrWhiteSpace(p)) ?? "";
    public static string Name(JsonObject entry) => First(S(entry["metadata"], "title"), S(entry, "original"), S(entry, "title"));
    public static string Norm(string name) => string.Join(' ', Regex.Matches(name.Normalize(NormalizationForm.FormKC)
        .ToLowerInvariant().Replace('ё', 'е'), @"\w+").Select(x => x.Value));
    public static string Limit(string s, int length) => s.Length <= length ? s : s[..length];
    public static string Text(string s, int length = 900)
    {
        s = Regex.Replace(s, @"\(?\[[^\]\n]*\]\([^\n)]*\)\)?|https?://[^\s<>()[\]]+|\(\s*\)|\[\s*\]|\*{1,2}", "");
        return Limit(Regex.Replace(Regex.Replace(s, @"\s+", " ").Trim(), @"\s+([.,;:])", "$1"), length);
    }
    public static BadHttpRequestException Fail(string message, int status = 400) => new(message, status);
    public static SqliteCommand Command(SqliteConnection db, SqliteTransaction? tx, string sql, params (string, object?)[] values)
    {
        var cmd = db.CreateCommand();
        cmd.Transaction = tx;
        cmd.CommandText = sql;
        foreach (var (key, value) in values) cmd.Parameters.AddWithValue(key, value ?? DBNull.Value);
        return cmd;
    }
    public static async Task<JsonObject> OpenAi(IHttpClientFactory factory, string key, object payload, int timeout, CancellationToken ct)
    {
        using var client = factory.CreateClient();
        client.Timeout = TimeSpan.FromSeconds(timeout);
        using var request = new HttpRequestMessage(HttpMethod.Post, "https://api.openai.com/v1/responses");
        request.Headers.Authorization = new AuthenticationHeaderValue("Bearer", key);
        request.Content = JsonContent.Create(payload, options: Options);
        try
        {
            using var response = await client.SendAsync(request, ct);
            if (!response.IsSuccessStatusCode)
                throw Fail($"OpenAI returned HTTP {(int)response.StatusCode}. Check your API key and project access.", 502);
            return (await response.Content.ReadFromJsonAsync<JsonObject>(ct)) ?? throw Fail("OpenAI returned no result.", 502);
        }
        catch (HttpRequestException) { throw Fail("Could not reach OpenAI. Try again.", 502); }
        catch (TaskCanceledException) when (!ct.IsCancellationRequested) { throw Fail("OpenAI timed out. Try again.", 504); }
    }
    public static IEnumerable<JsonObject> OutputText(JsonObject response) => Rows(response["output"])
        .Where(x => S(x, "type") == "message").SelectMany(x => Rows(x["content"])).Where(x => S(x, "type") == "output_text");
}
