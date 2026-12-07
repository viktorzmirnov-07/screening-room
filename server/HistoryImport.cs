using System.Globalization;
using System.Text.Json.Nodes;
using System.Text.RegularExpressions;
using static FeatureJson;

internal static class HistoryImport
{
    internal static IResult Import(JsonObject body, RoomDb room)
    {
        if (body["text"] is not JsonValue source || !source.TryGetValue<string>(out var text) || string.IsNullOrWhiteSpace(text))
            throw Fail("Paste a viewing history.");
        var day = S(body, "reference");
        var reference = day == "" ? DateOnly.FromDateTime(DateTime.Today) : DateOnly.ParseExact(day, "yyyy-MM-dd", CultureInfo.InvariantCulture);
        var aliasFile = Path.Combine(room.Root, "aliases.txt");
        var aliases = (File.Exists(aliasFile) ? File.ReadLines(aliasFile) : []).Where(s => s.Contains('|'))
            .Select(s => s.Split('|', 2)).GroupBy(a => Norm(a[0])).ToDictionary(g => g.Key, g => g.Last()[1]);
        List<JsonObject> rows = [];
        foreach (var raw in text.TrimStart('\uFEFF').Split('\n'))
        {
            var line = raw.Trim();
            var parts = line.Split('\t', StringSplitOptions.TrimEntries);
            if (parts.Length < 2 || !Regex.IsMatch(parts[0], @"^(сегодня|вчера|\d{2}-\d{2}-\d{4})$", RegexOptions.IgnoreCase))
            {
                if (rows.Count > 0 && Regex.IsMatch(line, @"^(смотреть|доступ[а-я]+)\s", RegexOptions.IgnoreCase))
                    rows[^1]["import_note"] = (S(rows[^1], "import_note") + " " + line).Trim();
                continue;
            }
            var date = parts[0].ToLowerInvariant() switch { "сегодня" => reference, "вчера" => reference.AddDays(-1), _ => DateOnly.ParseExact(parts[0], "dd-MM-yyyy", CultureInfo.InvariantCulture) };
            var label = parts[1];
            var year = Regex.Match(label, @"\s+\((\d{4})([^()]*)\)$");
            var title = year.Success ? Regex.Replace(label[..year.Index].Trim(), @"\s+\(" + year.Groups[1].Value + @"\)$", "") : label;
            var extra = parts.ElementAtOrDefault(2) ?? "";
            var progress = Regex.Match(extra, @"^(\d+)\s+сезон\s+(\d+)\s+серия(?:\s+\((.*)\))?$");
            var tv = progress.Success || year.Groups[2].Value.Trim() != "";
            var entry = LibraryApi.Clean(Obj(new
            {
                title,
                original = aliases.GetValueOrDefault(Norm(title + " " + year.Groups[1].Value), aliases.GetValueOrDefault(Norm(title), "")),
                year = year.Groups[1].Value,
                kind = tv ? "tv" : "movie",
                status = tv ? "logged" : "watched",
                watched_on = date.ToString("yyyy-MM-dd"),
                season = progress.Groups[1].Value,
                episode = progress.Groups[2].Value,
                audio = progress.Success ? progress.Groups[3].Value : extra
            }));
            rows.Add(entry);
        }
        if (rows.Count == 0) throw Fail("No dated history rows were found.");
        using var db = room.Open();
        using var tx = db.BeginTransaction();
        int added = 0;
        foreach (var row in rows)
        {
            if (S(row, "kind") == "tv" && Norm(S(row, "import_note")).StartsWith("смотреть")) row["status"] = "watching";
            if (LibraryApi.Write(db, tx, row, null, ignoreExisting: true) > 0) added++;
        }
        tx.Commit();
        return Results.Ok(new { parsed = rows.Count, added, existing = rows.Count - added });
    }
}
