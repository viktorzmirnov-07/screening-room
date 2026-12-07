using Microsoft.Data.Sqlite;
using Xunit;

namespace ScreeningRoom.Tests;

public sealed class LibraryInitializationTests
{
    [Fact]
    public void EmptyLibraryCanReopenAnOlderSchemaWithoutLosingItsTitles()
    {
        var folder = Directory.CreateTempSubdirectory("screening-library-");
        try
        {
            var room = new RoomDb(folder.FullName);
            room.Initialize();
            Assert.Empty(room.Entries());
            using (var db = room.Open())
            using (var setup = db.CreateCommand())
            {
                setup.CommandText = """
                    ALTER TABLE titles DROP COLUMN status_date;
                    ALTER TABLE titles DROP COLUMN taste_excluded;
                    ALTER TABLE titles DROP COLUMN franchise;
                    ALTER TABLE titles DROP COLUMN rezka_url;
                    INSERT INTO titles(title,identity,kind,status) VALUES('Example','movie|example|','movie','watchlist');
                    """;
                setup.ExecuteNonQuery();
            }
            room.Initialize();
            room.Initialize();
            var title = Assert.Single(room.Entries());
            Assert.Equal("Example", title["title"]!.GetValue<string>());
            Assert.Equal(0L, title["taste_excluded"]!.GetValue<long>());
            Assert.Equal("", title["franchise"]!.GetValue<string>());
        }
        finally
        {
            SqliteConnection.ClearAllPools();
            folder.Delete(true);
        }
    }
}
