using System.Security.Cryptography;
using System.Text;
using System.Text.Json.Nodes;
using System.Runtime.Versioning;

[SupportedOSPlatform("windows")]
public sealed class Vault(RoomDb db)
{
    readonly object gate = new();
    string PathName => Path.Combine(db.Root, "connections.dat");
    JsonObject Read() => File.Exists(PathName) ? JsonNode.Parse(File.ReadAllText(PathName))!.AsObject() : new();
    public string? Get(string service)
    {
        lock (gate)
        {
            var encoded = Read()[service]?.ToString();
            return string.IsNullOrEmpty(encoded) ? Environment.GetEnvironmentVariable(service == "tmdb" ? "TMDB_READ_TOKEN" : "OPENAI_API_KEY")
                : Encoding.UTF8.GetString(ProtectedData.Unprotect(Convert.FromBase64String(encoded), null, DataProtectionScope.CurrentUser));
        }
    }
    public void Set(string service, string token)
    {
        lock (gate)
        {
            var data = Read();
            if (token.Length == 0) data.Remove(service);
            else data[service] = Convert.ToBase64String(ProtectedData.Protect(Encoding.UTF8.GetBytes(token), null, DataProtectionScope.CurrentUser));
            File.WriteAllText(PathName + ".tmp", data.ToJsonString());
            File.Move(PathName + ".tmp", PathName, true);
        }
    }
}
