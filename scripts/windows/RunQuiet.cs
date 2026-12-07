using System;
using System.ComponentModel;
using System.Diagnostics;
using System.IO;

internal static class RunQuiet
{
    private static int Main(string[] args)
    {
        if (args.Length != 1 || !Path.IsPathRooted(args[0]) ||
            !string.Equals(Path.GetExtension(args[0]), ".ps1", StringComparison.OrdinalIgnoreCase) ||
            !File.Exists(args[0]))
            return 2;

        var script = Path.GetFullPath(args[0]);
        var info = new ProcessStartInfo
        {
            FileName = Path.Combine(Environment.SystemDirectory, @"WindowsPowerShell\v1.0\powershell.exe"),
            Arguments = "-NoLogo -NoProfile -NonInteractive -ExecutionPolicy RemoteSigned -File \"" + script + "\"",
            UseShellExecute = false,
            CreateNoWindow = true,
            WorkingDirectory = Path.GetDirectoryName(script)
        };

        try
        {
            using (var child = Process.Start(info))
            {
                child.WaitForExit();
                return child.ExitCode;
            }
        }
        catch (Win32Exception error)
        {
            return error.NativeErrorCode == 0 ? 1 : error.NativeErrorCode;
        }
    }
}
