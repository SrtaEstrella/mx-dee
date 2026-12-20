// Windowless entry point for the login shortcut.
// A GUI-subsystem wrapper is needed because powershell.exe and node.exe are
// console programs: even Run(..., 0) / -WindowStyle Hidden still creates a
// hidden ConsoleWindowClass, which window managers can list as phantom items.
using System;
using System.Diagnostics;
using System.IO;

internal static class Program
{
    private static int Main(string[] args)
    {
        var scripts = AppDomain.CurrentDomain.BaseDirectory.TrimEnd(
            Path.DirectorySeparatorChar, Path.AltDirectorySeparatorChar);
        var root = Directory.GetParent(scripts).FullName;
        var powershell = Path.Combine(
            Environment.GetFolderPath(Environment.SpecialFolder.System),
            @"WindowsPowerShell\v1.0\powershell.exe");
        var script = Path.Combine(scripts, "launch.ps1");

        try
        {
            var arguments = "-NoLogo -NoProfile -NonInteractive -ExecutionPolicy Bypass -File \""
                + script + "\"";
            if (args.Length > 0)
            {
                arguments += " " + string.Join(" ", args);
            }
            Process.Start(new ProcessStartInfo
            {
                FileName = powershell,
                Arguments = arguments,
                WorkingDirectory = root,
                UseShellExecute = false,
                CreateNoWindow = true
            });
            return 0;
        }
        catch (Exception error)
        {
            try
            {
                var logDir = Path.Combine(root, "logs");
                Directory.CreateDirectory(logDir);
                File.AppendAllText(
                    Path.Combine(logDir, "launch.log"),
                    "[" + DateTimeOffset.Now.ToString("o")
                        + "] launcher failed: " + error.Message + Environment.NewLine);
            }
            catch
            {
                // There is nowhere left to report the failure.
            }
            return 1;
        }
    }
}
