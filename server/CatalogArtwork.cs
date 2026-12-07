using System.Collections.Concurrent;
using System.Globalization;
using System.IO.Compression;
using System.Text.RegularExpressions;
using Microsoft.Data.Sqlite;

public sealed partial class CatalogService
{
    readonly SemaphoreSlim artGate = new(3);
    readonly ConcurrentDictionary<string, Lazy<Task>> downloading = new();
    readonly ConcurrentDictionary<string, long> artFailures = new();
    long artRetry;
    long nextPrune;
    static readonly Regex ArtName = new(@"^[A-Za-z0-9_-]{1,100}\.(jpg|jpeg|png|webp)$", RegexOptions.Compiled);
    internal async Task<IResult> Artwork(string size, string name, HttpContext context)
    {
        if (size is not ("w185" or "w500" or "w1280" or "original") || !ArtName.IsMatch(name))
            return Results.NotFound();
        var folder = Path.Combine(db.Root, "artwork-cache");
        var target = Path.Combine(folder, size, name);
        if (!File.Exists(target))
        {
            if (Interlocked.Read(ref artRetry) > Now || artFailures.GetValueOrDefault(target) > Now)
                return Results.StatusCode(503);
            var item = downloading.GetOrAdd(target, _ => new Lazy<Task>(() => FetchImage(folder, size, name, target)));
            var task = item.Value;
            _ = task.ContinueWith(_ => downloading.TryRemove(new KeyValuePair<string, Lazy<Task>>(target, item)), CancellationToken.None, TaskContinuationOptions.ExecuteSynchronously, TaskScheduler.Default);
            await task.WaitAsync(context.RequestAborted);
        }
        else if (DateTime.UtcNow - File.GetLastWriteTimeUtc(target) > TimeSpan.FromDays(1))
            try
            {
                File.SetLastWriteTimeUtc(target, DateTime.UtcNow);
            }
            catch (IOException)
            {
            }

        context.Response.Headers.CacheControl = "private, max-age=604800";
        var mime = Path.GetExtension(name) switch
        {
            ".png" => "image/png",
            ".webp" => "image/webp",
            _ => "image/jpeg"
        };
        return Results.File(target, mime, enableRangeProcessing: true);
    }

    async Task FetchImage(string folder, string size, string name, string target)
    {
        await artGate.WaitAsync();
        string temp = target + "." + Guid.NewGuid().ToString("N") + ".tmp";
        try
        {
            if (File.Exists(target))
                return;
            if (Interlocked.Read(ref artRetry) > Now)
                throw new BadHttpRequestException("Artwork provider requested a pause.", 503);
            using var client = clients.CreateClient();
            using var response = await client.GetAsync("https://image.tmdb.org/t/p/" + size + "/" + name, HttpCompletionOption.ResponseHeadersRead);
            if ((int)response.StatusCode == 429)
            {
                Interlocked.Exchange(ref artRetry, Math.Max(Now + 1, response.Headers.RetryAfter?.Date?.ToUnixTimeSeconds() ?? Now + (long)(response.Headers.RetryAfter?.Delta?.TotalSeconds ?? 30)));
                throw new BadHttpRequestException("Artwork provider requested a pause.", 503);
            }
            if (response.StatusCode == System.Net.HttpStatusCode.NotFound) throw new BadHttpRequestException("Artwork not found.", 404);
            response.EnsureSuccessStatusCode();
            int limit = size == "original" ? 24 * 1024 * 1024 : 6 * 1024 * 1024;
            if (response.Content.Headers.ContentType?.MediaType is not ("image/jpeg" or "image/png" or "image/webp") || response.Content.Headers.ContentLength > limit)
                throw new BadHttpRequestException("Invalid artwork response.", 502);
            Directory.CreateDirectory(Path.GetDirectoryName(target)!);
            int count = 0;
            await using (var stream = await response.Content.ReadAsStreamAsync())
            await using (var output = File.Create(temp))
            {
                var buffer = new byte[65536];
                int n;
                while ((n = await stream.ReadAsync(buffer)) > 0)
                {
                    count += n;
                    if (count > limit)
                        throw new BadHttpRequestException("Artwork exceeds size limit.", 502);
                    await output.WriteAsync(buffer.AsMemory(0, n));
                }
            }

            if (count == 0)
                throw new BadHttpRequestException("Empty artwork response.", 502);
            File.Move(temp, target, true);
            if (size == "original" || Now >= Interlocked.Read(ref nextPrune))
            {
                Interlocked.Exchange(ref nextPrune, Now + 60);
                var files = new DirectoryInfo(folder).EnumerateFiles("*", SearchOption.AllDirectories).Where(f => ArtName.IsMatch(f.Name)).OrderBy(f => f.LastWriteTimeUtc).ToList();
                long total = files.Where(f => f.Exists).Sum(f => f.Length);
                foreach (var file in files)
                {
                    if (total <= 256L * 1024 * 1024)
                        break;
                    if (file.FullName == target)
                        continue;
                    try
                    {
                        long length = file.Length;
                        file.Delete();
                        total -= length;
                    }
                    catch (IOException)
                    {
                    }
                }
            }
        }
        catch (Exception ex) when (ex is HttpRequestException or IOException or BadHttpRequestException or TaskCanceledException)
        {
            artFailures[target] = Now + 120;
            if (artFailures.Count > 1000)
                foreach (var kv in artFailures.Where(x => x.Value < Now))
                    artFailures.TryRemove(kv.Key, out _);
            if (ex is BadHttpRequestException) throw;
            throw new BadHttpRequestException("Artwork could not be downloaded.", 502);
        }
        finally
        {
            try
            {
                File.Delete(temp);
            }
            catch (IOException)
            {
            }

            artGate.Release();
        }
    }
}

// Refresh the local IMDb dataset atomically. HTTP handlers continue using the last complete snapshot.
public sealed class CatalogRatingsWorker(RoomDb db, IHttpClientFactory clients, ILogger<CatalogRatingsWorker> logger) : BackgroundService
{
    protected override async Task ExecuteAsync(CancellationToken ct)
    {
        string file = Path.Combine(db.Root, "imdb.sqlite");
        while (!ct.IsCancellationRequested)
        {
            if (File.Exists(file) ? File.GetLastWriteTimeUtc(file) < DateTime.UtcNow.AddDays(-7) : LibraryHasTitles())
            {
                try
                {
                    await Update(file, ct);
                }
                catch (OperationCanceledException) when (ct.IsCancellationRequested)
                {
                    return;
                }
                catch (Exception ex)
                {
                    logger.LogWarning("IMDb refresh failed ({Type}). The saved ratings remain available.", ex.GetType().Name);
                }
            }

            await Task.Delay(TimeSpan.FromDays(1), ct);
        }
    }

    bool LibraryHasTitles()
    {
        using var connection = db.Open();
        using var command = connection.CreateCommand();
        command.CommandText = "SELECT EXISTS(SELECT 1 FROM titles)";
        return (long)command.ExecuteScalar()! != 0;
    }

    async Task Update(string file, CancellationToken ct)
    {
        var temp = file + "." + Guid.NewGuid().ToString("N") + ".tmp";
        try
        {
            using var client = clients.CreateClient();
            using var response = await client.GetAsync("https://datasets.imdbws.com/title.ratings.tsv.gz", HttpCompletionOption.ResponseHeadersRead, ct);
            response.EnsureSuccessStatusCode();
            await using var stream = await response.Content.ReadAsStreamAsync(ct);
            await using var gzip = new GZipStream(stream, CompressionMode.Decompress);
            using var input = new StreamReader(gzip);
            if (await input.ReadLineAsync(ct) != "tconst\taverageRating\tnumVotes")
                throw new InvalidDataException("Unexpected IMDb dataset header.");
            using (var conn = new SqliteConnection(new SqliteConnectionStringBuilder { DataSource = temp, Pooling = false }.ToString()))
            {
                conn.Open();
                using var create = conn.CreateCommand();
                create.CommandText = "CREATE TABLE ratings(id TEXT PRIMARY KEY,rating REAL NOT NULL,votes INTEGER NOT NULL) WITHOUT ROWID";
                create.ExecuteNonQuery();
                using var tx = conn.BeginTransaction();
                using var cmd = conn.CreateCommand();
                cmd.Transaction = tx;
                cmd.CommandText = "INSERT INTO ratings VALUES($id,$score,$votes)";
                var id = cmd.Parameters.Add("$id", SqliteType.Text);
                var score = cmd.Parameters.Add("$score", SqliteType.Real);
                var votes = cmd.Parameters.Add("$votes", SqliteType.Integer);
                int count = 0;
                while (await input.ReadLineAsync(ct) is string line)
                {
                    var parts = line.Split('\t');
                    if (parts.Length != 3)
                        throw new InvalidDataException("Invalid IMDb record.");
                    id.Value = parts[0];
                    score.Value = double.Parse(parts[1], CultureInfo.InvariantCulture);
                    votes.Value = int.Parse(parts[2], CultureInfo.InvariantCulture);
                    cmd.ExecuteNonQuery();
                    count++;
                }

                if (count < 100000)
                    throw new InvalidDataException("Incomplete IMDb export.");
                tx.Commit();
            }

            File.Move(temp, file, true);
        }
        finally
        {
            File.Delete(temp);
        }
    }
}
