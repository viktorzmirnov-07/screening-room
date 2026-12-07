# Screening Room

Standalone Windows media library. The ASP.NET Core server hosts the React client under `/screening/`. The optional Rezka metadata lookup uses Playwright with Microsoft Edge.

## Set up Screening Room

Open **Screening Room** from the Windows Start menu or App Manager. You can start tracking titles immediately. For optional provider connections, open Settings on the PC that runs Screening Room. Credential changes are available at its local address. [Open Settings on this PC](http://127.0.0.1:8095/screening/settings/)

- **Movie and TV details.** Under **Connections → The Movie Database**, paste your TMDB **API Read Access Token** and select **Connect**. Screening Room verifies the token with TMDB and starts looking up missing details. **Manage keys** opens your TMDB account’s API settings.
- **AI picks and release research.** Under **Connections → OpenAI**, enter your **OpenAI API key** and select **Connect**. **Manage keys** opens the OpenAI API keys page. **Connected** means the app has a saved key. OpenAI checks it when you run a recommendation or release search. Use **Replace** to update a saved credential.
- **Start your library.** Choose **Add title**, search for a movie or series, select the match and its **Watch status**, then choose **Add to library**. For a dated list you already have, open **Settings → Import watch history**, paste it into **Dated viewing list** and choose **Import history**. Screening Room tracks these entries without requiring a folder of video files.

## Build and test

Use the .NET 10 SDK and Node.js 22.12 or later with npm. From the repository root in PowerShell:

```powershell
npm.cmd ci
npm.cmd ci --prefix client
npm.cmd run build --prefix client
dotnet test tests/ScreeningRoom.Tests/ScreeningRoom.Tests.csproj -c Release
dotnet publish server/ScreeningRoom.csproj -c Release -o publish
npm.cmd ci --omit=dev --prefix publish
```

The last step installs the browser helper's dependency into the publish directory. Install Microsoft Edge on the Windows machine if you want to use Rezka checks.

## Install the quiet Windows launcher

After publishing, run this once from the repository root as the Windows user who will open Screening Room.

```powershell
.\scripts\windows\Install-QuietLauncher.ps1 -PublishDirectory .\publish
```

Open **Screening Room** from Start. Its shortcut starts the app on demand and opens your browser after the server is ready. App Manager can start the same scheduled task, named `Screening Room`. Both launch the server in the background with no console window. The launcher stores its settings and `standalone.log` in `%LOCALAPPDATA%\ScreeningRoom\launcher`.

For an existing library, pass `-DataDirectory "<library-directory>"`. If you use Tailscale Serve, pass your existing `-ProxyPort` and `-PrivateOrigin` from the setup below. To point this launcher at a later publish, rerun the installer with the new `-PublishDirectory`. It retains the library, port, and Tailscale settings you omit. If a different launcher already owns the name, the installer stops before modifying it. For a separate installation, choose a distinct `-TaskName`, `-LauncherDirectory`, `-Port`, and `-DataDirectory`.

## Run independently

In the published directory, run `dotnet ScreeningRoom.dll` and open [Screening Room on this PC](http://127.0.0.1:8095/screening/). App Manager can launch the same app. Screening Room has no separate account and does not need a running manager. Its default listener is loopback only.

A fresh installation creates its own library in `%LOCALAPPDATA%\ScreeningRoom\data`. Use `--DataDir "<library-directory>"` for an existing library. Older installations with a library in the content root retain that location. The library, IMDb cache, artwork and encrypted connections all live in the data directory. Add or change provider credentials in Settings from the direct loopback URL on the same Windows account.

To share with your own tailnet, set `--ProxyPort <separate-loopback-port> --PrivateOrigin https://<device>.<tailnet>.ts.net:<external-port>` and configure a **private** Tailscale Serve HTTPS endpoint to that second loopback port. Tailnet devices can use the library and research tools. Credential changes require the direct local URL. Use Tailscale access controls to choose who can reach the endpoint.

For a separate preview, run `.\Start-Preview.ps1`. It uses its own data directory and port 8105. New previews start empty. Explicitly pass `--PreviewSource "<library-directory>"` to seed an initial snapshot. A snapshot can include encrypted connection settings and artwork, so use a private target directory.
