using System;
using System.IO;
using System.Text;
using System.Linq;
using System.Diagnostics;
using System.Windows.Forms;

internal static class OceanStart
{
    static readonly byte[] Setting = Encoding.ASCII.GetBytes("\r\ns_TerritoryTilesPerTerritory=2000\r\n");
    const string Config = "config_EE2X.cfg";
    const string Backup = Config + ".ocean-original";

    static void Restore(byte[] original)
    {
        using (var file = new FileStream(Config, FileMode.Open, FileAccess.ReadWrite, FileShare.Read))
        {
            var current = new BinaryReader(file).ReadBytes(checked((int)file.Length));
            if (current.SequenceEqual(original.Concat(Setting)))
                file.SetLength(original.Length);
            else if (!current.SequenceEqual(original))
                throw new IOException("配置已被修改，保留现场。请核对 " + Backup);
        }
        File.Delete(Backup);
    }

    [STAThread]
    static int Main()
    {
        try
        {
            Directory.SetCurrentDirectory(AppDomain.CurrentDomain.BaseDirectory);
            string exe = Path.GetFullPath("EE2X.exe");
            if (!File.Exists(exe)) throw new IOException("请从游戏目录启动，缺少 EE2X.exe");
            using (var gate = new System.Threading.Mutex(false, @"Local\EE2XOceanStart"))
            {
                try {
                    if (!gate.WaitOne(0)) throw new IOException("远洋模式正在启动，请勿重复运行。");
                } catch (System.Threading.AbandonedMutexException) {}
                if (Process.GetProcessesByName("EE2X").Length != 0)
                    throw new IOException("请先退出已运行的 EE2X。");
                if (File.Exists(Backup)) Restore(File.ReadAllBytes(Backup));
                byte[] original = File.ReadAllBytes(Config);
                if (Encoding.ASCII.GetString(original).IndexOf("s_TerritoryTilesPerTerritory", StringComparison.OrdinalIgnoreCase) >= 0)
                    throw new IOException("配置中已有自定义领土参数，请先检查 " + Config);
                using (var saved = File.Open(Backup, FileMode.CreateNew, FileAccess.Write))
                    saved.Write(original, 0, original.Length);
                try
                {
                    using (var file = File.Open(Config, FileMode.Append, FileAccess.Write, FileShare.Read))
                        file.Write(Setting, 0, Setting.Length);
                    var launch = new ProcessStartInfo(exe) { UseShellExecute = false, WorkingDirectory = Directory.GetCurrentDirectory() };
                    // Allow the patch subprocess in a subdirectory to find the installed game DLLs.
                    launch.EnvironmentVariables["PATH"] = launch.WorkingDirectory + ";" + launch.EnvironmentVariables["PATH"];
                    using (var game = Process.Start(launch))
                        game.WaitForExit(45000);
                }
                finally { Restore(original); }
            }
            return 0;
        }
        catch (Exception e)
        {
            MessageBox.Show(e.Message, "远洋大地块启动", MessageBoxButtons.OK, MessageBoxIcon.Warning);
            return 1;
        }
    }
}
