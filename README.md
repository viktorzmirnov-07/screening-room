# Screening Room

Screening Room is a personal watch library for Windows. Track movies and TV series, save titles for later, and pick up where you left off.

![Screening Room Library with poster cards, personal ratings, watch statuses, and filters](docs/images/library.png)

## What you can do

| View | What it shows |
| --- | --- |
| **Library** | Browse your saved titles as a grid or list. Filter by format and watch status, or sort by rating. |
| **Watch Later** | Keep movies and series you want to watch in a separate list. |
| **Title details** | See cast and credits, update your rating, and check which episodes are left. |
| **Upcoming** | See release dates from your library or browse all scheduled releases. |
| **Release research** | Check upcoming and unconfirmed releases with source links. |
| **My taste** | Rate titles, run a head-to-head tournament, and save AI picks based on your viewing history. |

![Series details showing watch progress, the next episode to watch, and a future release](docs/images/title-details.png)

The screenshots use fictional titles, original sample posters, and sample viewing data.

## Try a fresh preview

Install the .NET 10 SDK and Node.js 22.12 or later with npm. Run this from the repository root in PowerShell.

```powershell
.\Start-Preview.ps1
```

The script builds and starts an empty preview library. Open the URL printed by the script. The default preview port is `8105`.

Choose **Add title**, search for a movie or series, and select a watch status. If you already have a dated watch list, paste it into **Settings → Import watch history → Dated viewing list**.

## Connect optional providers

Use Settings from the direct loopback address on the Windows PC that runs Screening Room.

- **The Movie Database.** Paste a TMDB **API Read Access Token** in **Connections → The Movie Database** and select **Connect**. Screening Room verifies the token and looks up missing title details.
- **OpenAI.** Enter your API key in **Connections → OpenAI** for AI picks and release research. **Manage keys** opens the provider’s key settings, and **Replace** updates a saved key.
- **Rezka.** Install Microsoft Edge to use the optional Playwright browser checks for title metadata and release availability.

## Build and test

The ASP.NET Core server serves the React app under `/screening/`. Run these commands from the repository root in PowerShell.

```powershell
npm.cmd ci
npm.cmd ci --prefix client
npm.cmd run build --prefix client
dotnet test tests/ScreeningRoom.Tests/ScreeningRoom.Tests.csproj -c Release
dotnet publish server/ScreeningRoom.csproj -c Release -o publish
npm.cmd ci --omit=dev --prefix publish
```

The last command installs the browser helper in the publish directory for optional Rezka checks.

## Run on Windows

From the publish directory, run `dotnet ScreeningRoom.dll`. The app starts on the local loopback address by default and uses no separate account. [Open Screening Room](http://127.0.0.1:8095/screening/)

To install the quiet Start menu launcher, run this from the repository root as the Windows user who will open Screening Room.

```powershell
.\scripts\windows\Install-QuietLauncher.ps1 -PublishDirectory .\publish
```

The **Screening Room** shortcut and App Manager start the same scheduled task on demand. The launcher stores its settings and `standalone.log` in `%LOCALAPPDATA%\ScreeningRoom\launcher`.

Rerun the installer with a new `-PublishDirectory` to update the launcher while retaining omitted library, port, and Tailscale settings. If a different launcher owns the task name, the installer stops before modifying it. Use distinct `-TaskName`, `-LauncherDirectory`, `-Port`, and `-DataDirectory` values for a separate installation.

### Local data and private access

- **Library data.** New standalone installs store the library, IMDb cache, artwork, and encrypted provider connections in `%LOCALAPPDATA%\ScreeningRoom\data`. Use `--DataDir "<library-directory>"` for an existing library, or `-DataDirectory` with the launcher installer. Older installs with a library in the content root retain that location.
- **Tailscale access.** Configure a private Tailscale Serve HTTPS endpoint to a separate loopback port. Pass `--ProxyPort <separate-loopback-port>` and `--PrivateOrigin https://<device>.<tailnet>.ts.net:<external-port>` when starting the app, or `-ProxyPort` and `-PrivateOrigin` with the launcher installer. Use Tailscale access controls to choose who can browse the library and research pages. Change provider credentials from the direct loopback URL.
- **Preview snapshot.** To seed a separate preview, pass `--PreviewSource "<library-directory>"` with `--PreviewPort` and a separate `--DataDir` when starting the published app. A snapshot can include encrypted connection settings and artwork, so use a private target directory.
