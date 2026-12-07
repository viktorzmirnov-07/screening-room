# Screening Room

Windows media library for App Manager. The ASP.NET Core server hosts the React client under `/screening/`. The optional Rezka metadata lookup uses Playwright with Microsoft Edge.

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

## Run through App Manager

Point the manager at the published directory and run `dotnet ScreeningRoom.dll --Managed true`. By default it uses the manager's private key from `%LOCALAPPDATA%\AppManager\internal.key`. Use `--HubRoot "<manager-state-directory>"` or `APP_MANAGER_DATA_DIR` for other locations. `APP_MANAGER_KEY_FILE` selects a specific key file. The service listens on loopback port 8095 by default. Open the app through the manager so it can supply the internal request header.

A new managed installation creates an empty library in `%LOCALAPPDATA%\ScreeningRoom\data`. To use an existing library, pass `--DataDir "<library-directory>"`. Older launch registrations with a library beside the content root retain that location. The library, IMDb cache, artwork and connection settings live in the data directory. Add provider credentials through Settings on the same Windows account. Windows protects stored credentials for that account.

For a separate local preview, run `.\Start-Preview.ps1` with App Manager sign-in available. Its default port is 8105. The preview uses its own data directory. New previews start empty. You can explicitly pass `--PreviewSource "<library-directory>"` to the server when an initial snapshot is wanted. A snapshot may include local credentials and artwork, so use a private target directory.
