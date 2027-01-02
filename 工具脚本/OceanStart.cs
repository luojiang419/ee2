using System;
using System.Diagnostics;
using System.IO;
using System.Windows.Forms;

// Compatibility for 3.0.5 shortcuts. Global territory size is set by config_EE2X.cfg.
internal static class OceanStart
{
    [STAThread]
    static int Main()
    {
        try
        {
            var root = AppDomain.CurrentDomain.BaseDirectory;
            var exe = Path.Combine(root, "EE2X.exe");
            if (!File.Exists(exe)) throw new FileNotFoundException("缺少 EE2X.exe");
            if (Process.GetProcessesByName("EE2X").Length == 0)
                Process.Start(new ProcessStartInfo(exe) { WorkingDirectory = root, UseShellExecute = false });
            return 0;
        }
        catch (Exception e)
        {
            MessageBox.Show(e.Message, "EE2X", MessageBoxButtons.OK, MessageBoxIcon.Warning);
            return 1;
        }
    }
}
