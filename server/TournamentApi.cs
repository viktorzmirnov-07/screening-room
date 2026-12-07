using Microsoft.Data.Sqlite;
using System.Numerics;
using System.Security.Cryptography;
using System.Text.Json;
using System.Text.Json.Nodes;
using static FeatureJson;

public static class TournamentApi
{
    private sealed class Game
    {
        public required string Id { get; init; }
        public required List<JsonObject> Entrants { get; set; }
        public required long?[] Seeds { get; set; }
        public Dictionary<string, long> Picks { get; set; } = [];
        public int? Revision { get; set; }
        public int CurrentRevision() => Revision ?? Picks.Count;
    }

    private sealed record Match(string Key, long?[] Pair, long? Winner, bool Bye, bool[] Vacant);
    private static readonly JsonSerializerOptions Storage = new(JsonSerializerDefaults.Web);

    public static void Map(WebApplication app)
    {
        app.MapGet("/api/tournament", (RoomDb library, string? scope) => Run(library, Scope(scope ?? "tv"), null, false));
        app.MapPost("/api/tournament/start", (RoomDb library, JsonObject body) => Run(library, Scope(S(body, "scope")), body, true));
        app.MapPost("/api/tournament/pick", (RoomDb library, JsonObject body) => Run(library, Scope(S(body, "scope")), body, false));
    }

    private static string Scope(string value) => value is "tv" or "movie" or "all" ? value : throw Fail("Choose TV series, movies, or both.");

    private static List<JsonObject> Entrants(SqliteConnection db, SqliteTransaction tx, string scope)
    {
        using var cmd = Command(db, tx, """
            SELECT id,title,original,year,kind,metadata FROM titles
            WHERE kind IN ('tv','movie') AND ($scope='all' OR kind=$scope) AND status<>'watchlist' AND taste_excluded=0
            ORDER BY id
            """, ("$scope", scope));
        using var reader = cmd.ExecuteReader();
        var result = new List<JsonObject>();
        while (reader.Read())
        {
            var meta = JsonNode.Parse(reader.GetString(5));
            result.Add(Obj(new
            {
                id = reader.GetInt64(0),
                title = First(S(meta, "title"), reader.GetString(2), reader.GetString(1)),
                year = reader.IsDBNull(3) ? N(meta, "year") : reader.GetInt64(3),
                kind = reader.GetString(4),
                poster = meta?["poster"],
                poster_original = meta?["poster_original"]
            }));
        }
        return result;
    }

    private static Game Start(List<JsonObject> entrants, string id)
    {
        var ids = entrants.Select(x => N(x, "id")!.Value).ToArray();
        RandomNumberGenerator.Shuffle(ids.AsSpan());
        var size = (int)BitOperations.RoundUpToPowerOf2((uint)ids.Length);
        var matchOrder = Enumerable.Range(0, size / 2).ToArray();
        RandomNumberGenerator.Shuffle(matchOrder.AsSpan());
        var byes = matchOrder.Take(size - ids.Length).ToHashSet();
        var seeds = new long?[size];
        int cursor = 0;
        for (int i = 0; i < size / 2; i++)
        {
            seeds[2 * i] = ids[cursor++];
            if (!byes.Contains(i)) seeds[2 * i + 1] = ids[cursor++];
        }
        return new Game { Id = id, Entrants = entrants, Seeds = seeds };
    }

    private static List<List<Match>> Draw(Game game, Dictionary<string, long?[]>? previous = null)
    {
        var rounds = new List<List<Match>>();
        var slots = game.Seeds.Select(id => (Id: id, Complete: true)).ToList();
        while (slots.Count > 1)
        {
            var matches = new List<Match>();
            var advancing = new List<(long? Id, bool Complete)>();
            for (int i = 0; i < slots.Count; i += 2)
            {
                var left = slots[i]; var right = slots[i + 1];
                long?[] pair = [left.Id, right.Id];
                bool[] vacant = [left.Id is null && left.Complete, right.Id is null && right.Complete];
                var bye = left.Complete && right.Complete && (vacant[0] || vacant[1]);
                var key = $"{rounds.Count}-{i / 2}";
                long? winner = bye ? left.Id ?? right.Id : null;
                if (left.Id.HasValue && right.Id.HasValue && game.Picks.TryGetValue(key, out var choice) &&
                    (previous is null || previous.TryGetValue(key, out var old) && old.SequenceEqual(pair)))
                    winner = choice;
                matches.Add(new Match(key, pair, winner, bye, vacant));
                advancing.Add((winner, bye || winner.HasValue));
            }
            slots = advancing;
            rounds.Add(matches);
        }
        return rounds;
    }

    private static void Save(SqliteConnection db, SqliteTransaction tx, string scope, Game? game)
    {
        using var cmd = game is null ? Command(db, tx, "DELETE FROM tournaments WHERE scope=$s", ("$s", scope)) :
            Command(db, tx, "INSERT INTO tournaments VALUES($s,$g) ON CONFLICT(scope) DO UPDATE SET game=excluded.game",
                ("$s", scope), ("$g", JsonSerializer.Serialize(game, Storage)));
        cmd.ExecuteNonQuery();
    }

    private static Game? Withdraw(SqliteConnection db, SqliteTransaction tx, string scope, Game game, HashSet<long> ids)
    {
        var pairs = Draw(game).SelectMany(x => x).ToDictionary(x => x.Key, x => x.Pair);
        game.Revision = game.CurrentRevision() + 1;
        game.Entrants.RemoveAll(e => ids.Contains(N(e, "id")!.Value));
        game.Seeds = game.Seeds.Select(id => id.HasValue && ids.Contains(id.Value) ? null : id).ToArray();
        game.Picks = Draw(game, pairs).SelectMany(x => x).Where(m => m.Winner.HasValue && !m.Bye)
            .ToDictionary(m => m.Key, m => m.Winner!.Value);
        var remaining = game.Entrants.Count == 0 ? null : game;
        Save(db, tx, scope, remaining);
        return remaining;
    }

    public static void WithdrawTitle(SqliteConnection db, SqliteTransaction transaction, long id)
    {
        using var exists = Command(db, transaction, "SELECT 1 FROM sqlite_master WHERE type='table' AND name='tournaments'");
        if (exists.ExecuteScalar() is null) return;
        using var cmd = Command(db, transaction, "SELECT scope,game FROM tournaments");
        var games = new List<(string Scope, Game State)>();
        using (var reader = cmd.ExecuteReader())
            while (reader.Read()) games.Add((reader.GetString(0), JsonSerializer.Deserialize<Game>(reader.GetString(1), Storage)!));
        foreach (var (scope, state) in games)
            if (state.Seeds.Contains(id)) Withdraw(db, transaction, scope, state, [id]);
    }

    private static IResult Run(RoomDb library, string scope, JsonObject? body, bool starting)
    {
        using var db = library.Open();
        using var tx = db.BeginTransaction(deferred: false);
        using (var create = Command(db, tx, "CREATE TABLE IF NOT EXISTS tournaments(scope TEXT PRIMARY KEY,game TEXT NOT NULL)"))
            create.ExecuteNonQuery();
        var entrants = Entrants(db, tx, scope);
        using var get = Command(db, tx, "SELECT game FROM tournaments WHERE scope=$s", ("$s", scope));
        var game = get.ExecuteScalar() is string raw ? JsonSerializer.Deserialize<Game>(raw, Storage) : null;
        if (game is not null)
        {
            var present = entrants.Select(e => N(e, "id")!.Value).ToHashSet();
            var missing = game.Entrants.Select(e => N(e, "id")!.Value).Where(id => !present.Contains(id)).ToHashSet();
            if (missing.Count > 0) game = Withdraw(db, tx, scope, game, missing);
        }
        if (body is not null)
        {
            var id = S(body, "game");
            if (!Guid.TryParseExact(id, "N", out var parsed) || parsed.ToString("N") != id) throw Fail("Invalid bracket identifier.");
            if (starting && game?.Id != id)
            {
                if (game is not null && (S(body, "previous") != game.Id || N(body, "revision") != game.CurrentRevision()))
                    throw Fail("This bracket changed. Review it before starting another.", 409);
                if (game is null && body["previous"] is not null) throw Fail("This bracket is no longer available.", 409);
                if (entrants.Count < 2) throw Fail("At least two watched titles are needed to start this bracket.");
                game = Start(entrants, id);
                Save(db, tx, scope, game);
            }
            else if (!starting)
            {
                if (game is null || game.Id != id) throw Fail("A different bracket is open. Your view will refresh.", 409);
                var choice = N(body, "winner");
                var match = Draw(game).SelectMany(x => x).FirstOrDefault(m => m.Key == S(body, "match"));
                if (choice is null || match is null || match.Pair.Contains(null) || !match.Pair.Contains(choice))
                    throw Fail("Choose a title from an available matchup.");
                if ((body.ContainsKey("pair") || game.CurrentRevision() > game.Picks.Count) &&
                    !JsonNode.DeepEquals(body["pair"], ArrayOf(match.Pair))) throw Fail("The titles in this matchup changed. Choose again.", 409);
                if (match.Winner is not null && match.Winner != choice) throw Fail("This matchup already has a winner.", 409);
                if (match.Winner is null)
                {
                    game.Revision = game.CurrentRevision() + 1;
                    game.Picks[match.Key] = choice.Value;
                    Save(db, tx, scope, game);
                }
            }
        }
        tx.Commit();
        if (game is null) return Results.Ok(new { scope, game = (object?)null, eligible = entrants.Count });
        var rounds = Draw(game);
        return Results.Ok(new
        {
            scope,
            game = new
            {
                id = game.Id,
                entrants = game.Entrants,
                rounds,
                revision = game.CurrentRevision(),
                picked = game.Picks.Count,
                champion = rounds[^1][0].Winner
            }
        });
    }
}
