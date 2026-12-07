using System.Net;
using System.Net.Http.Json;
using System.Text.Json.Nodes;
using Xunit;

namespace ScreeningRoom.Tests;

public sealed class PreviewTests : IAsyncLifetime
{
    private readonly PreviewFixture preview = new();
    public Task InitializeAsync() => preview.InitializeAsync();
    public Task DisposeAsync() => preview.DisposeAsync();

    [Fact]
    public async Task StandaloneRoutesOpenWithoutCookiesAndWritesRequireSameOrigin()
    {
        Assert.Contains("Synthetic Screening Room", await preview.Page("/screening/taste/tournament/"));
        using var landing = await preview.Client.GetAsync("/");
        Assert.Equal(HttpStatusCode.OK, landing.StatusCode);
        Assert.Equal("/screening/", landing.RequestMessage!.RequestUri!.AbsolutePath);
        Assert.Equal(HttpStatusCode.Forbidden, (await preview.Api("titles/quick-add", HttpMethod.Post, new { }, origin: null)).Code);
        Assert.Equal(HttpStatusCode.Forbidden, (await preview.Api("titles/quick-add", HttpMethod.Post, new { }, origin: "https://example.org")).Code);
        Assert.Equal(HttpStatusCode.NotFound, (await preview.Api("absent")).Code);
        var picks = await preview.Api("recommendations");
        Assert.Equal(HttpStatusCode.OK, picks.Code);
        Assert.Equal(3, (int?)picks.Json?["history_count"]);
    }

    [Fact]
    public async Task PrivateProxySeparatesRemoteRequestsFromLocalCredentialSetup()
    {
        var remote = new Uri(preview.ProxyAddress, "/screening/api/");
        async Task<HttpResponseMessage> Send(HttpMethod method, string path, string origin, object? body = null)
        {
            using var message = new HttpRequestMessage(method, new Uri(remote, path));
            message.Headers.Host = new Uri(PreviewFixture.PrivateOrigin).Authority;
            message.Headers.Add("Origin", origin);
            message.Headers.Add("X-Screening-Hub-Host", preview.Client.BaseAddress!.Authority);
            message.Headers.Add("X-Forwarded-Host", preview.Client.BaseAddress.Authority);
            if (body != null) message.Content = JsonContent.Create(body);
            return await preview.Client.SendAsync(message);
        }
        var state = await Send(HttpMethod.Get, "state", PreviewFixture.PrivateOrigin);
        Assert.Equal(HttpStatusCode.OK, state.StatusCode);
        Assert.False((await state.Content.ReadFromJsonAsync<JsonNode>())!["local_setup"]!.GetValue<bool>());
        var credentials = await Send(HttpMethod.Post, "settings", PreviewFixture.PrivateOrigin, new { service = "openai", token = "" });
        Assert.Equal(HttpStatusCode.Forbidden, credentials.StatusCode);
        var allowed = await Send(HttpMethod.Post, "settings", PreviewFixture.PrivateOrigin, new { region = "GB" });
        Assert.Equal(HttpStatusCode.OK, allowed.StatusCode);
        var wrongOrigin = await Send(HttpMethod.Post, "settings", preview.Client.BaseAddress!.GetLeftPart(UriPartial.Authority), new { region = "GB" });
        Assert.Equal(HttpStatusCode.Forbidden, wrongOrigin.StatusCode);
        Assert.True((await preview.Api("state")).Json!["local_setup"]!.GetValue<bool>());
    }
    [Fact]
    public async Task ConcurrentCardActionsPreserveIdentityAndPartialEdits()
    {
        var candidate = new { title = "A new fixture title", kind = "movie", year = 2018, status = "watchlist" };
        var responses = await Task.WhenAll(Enumerable.Range(0, 8)
            .Select(_ => preview.Api("titles/quick-add", HttpMethod.Post, candidate)));
        Assert.Single(responses, r => r.Code == HttpStatusCode.Created);
        Assert.Equal(7, responses.Count(r => r.Code == HttpStatusCode.OK));
        var id = Assert.Single(responses.Select(r => (long?)r.Json?["id"]).Distinct());
        Assert.NotNull(id);

        var edits = await Task.WhenAll(
            preview.Api("titles/" + id, HttpMethod.Patch, new { notes = "Saved alongside rating" }),
            preview.Api("titles/" + id, HttpMethod.Patch, new { rating = 9 }));
        Assert.All(edits, r => Assert.Equal(HttpStatusCode.OK, r.Code));
        var combined = await preview.Api("titles/" + id, HttpMethod.Patch, new { });
        Assert.Equal("Saved alongside rating", (string?)combined.Json?["notes"]);
        Assert.Equal(9, (int?)combined.Json?["rating"]);

        var promotion = new { library_id = id, status = "watched" };
        Assert.True((bool?)(await preview.Api("titles/quick-add", HttpMethod.Post, promotion)).Json?["changed"]);
        Assert.False((bool?)(await preview.Api("titles/quick-add", HttpMethod.Post, promotion)).Json?["changed"]);
        Assert.Equal(HttpStatusCode.OK, (await preview.Api("titles/" + id, HttpMethod.Delete)).Code);
        var replacement = await preview.Api("titles/quick-add", HttpMethod.Post, new { title = "Another work", kind = "movie", status = "watched" });
        Assert.True((long?)replacement.Json?["id"] > id);
        Assert.Equal(HttpStatusCode.NotFound, (await preview.Api("titles/" + id, HttpMethod.Patch, new { })).Code);
        Assert.Equal(3, preview.SourceTitleCount());
    }

    [Fact]
    public async Task BracketVotesCanBeRetriedAndWithdrawn()
    {
        var id = Guid.NewGuid().ToString("N");
        var start = new { scope = "all", game = id };
        var bracket = await preview.Api("tournament/start", HttpMethod.Post, start);
        Assert.Equal(HttpStatusCode.OK, bracket.Code);
        var same = await preview.Api("tournament/start", HttpMethod.Post, start);
        Assert.True(JsonNode.DeepEquals(bracket.Json, same.Json));

        var match = bracket.Json!["game"]!["rounds"]!.AsArray().SelectMany(r => r!.AsArray()).OfType<JsonObject>()
            .First(m => m["pair"]!.AsArray().All(p => p is not null));
        var pair = match["pair"]!.AsArray();
        var vote = new { scope = "all", game = id, match = (string?)match["key"], pair, winner = (long?)pair[0] };
        var first = await preview.Api("tournament/pick", HttpMethod.Post, vote);
        Assert.Equal(1, (int?)first.Json?["game"]?["picked"]);
        var retry = await preview.Api("tournament/pick", HttpMethod.Post, vote);
        Assert.True(JsonNode.DeepEquals(first.Json, retry.Json));
        var conflict = await preview.Api("tournament/pick", HttpMethod.Post,
            new { scope = "all", game = id, match = vote.match, pair, winner = (long?)pair[1] });
        Assert.Equal(HttpStatusCode.Conflict, conflict.Code);
        Assert.Equal(HttpStatusCode.OK, (await preview.Api("titles/" + vote.winner, HttpMethod.Delete)).Code);
        var after = await preview.Api("tournament?scope=all");
        Assert.DoesNotContain(after.Json!["game"]!["entrants"]!.AsArray(), e => (long?)e?["id"] == vote.winner);
        Assert.Equal(3, preview.SourceTitleCount());
    }

    [Fact]
    public async Task SavedRecommendationsCanBeReopenedRetriedAndDismissedOffline()
    {
        var snapshot = await preview.Api("recommendations");
        var item = Assert.Single(snapshot.Json!["items"]!.AsArray());
        var translations = await preview.Api("recommendations/russian-titles");
        Assert.Equal("Архивный фильм",(string?)translations.Json?["movie:999"]);
        Assert.Equal("Fixture One", (string?)item?["basis"]?[0]?["title"]);
        var retry = await preview.Api("recommendations", HttpMethod.Post, new { request_id = "completed-fixture-request" });
        Assert.True(JsonNode.DeepEquals(snapshot.Json, retry.Json));
        var dismissed = await preview.Api("recommendations/dismiss", HttpMethod.Post, item);
        Assert.Equal(HttpStatusCode.OK, dismissed.Code);
        var next = await preview.Api("recommendations");
        Assert.Empty(next.Json!["items"]!.AsArray());
    }

    [Fact]
    public async Task DatedHistoryCanBeImportedTwiceWithoutDuplicateRecords()
    {
        var upload = new {
            text = "сегодня\tТест (2020 – ...)\t1 сезон 4 серия (Субтитры)\nсмотреть ещё 6 серий\nвчера\tДругой тест (2001)\tДубляж",
            reference = "2026-04-01"
        };
        var first = await preview.Api("import", HttpMethod.Post, upload);
        Assert.Equal(2, (int?)first.Json?["added"]);
        var second = await preview.Api("import", HttpMethod.Post, upload);
        Assert.Equal(0, (int?)second.Json?["added"]);
        Assert.Equal(2, (int?)second.Json?["existing"]);
        Assert.Equal(3, preview.SourceTitleCount());
    }
}
