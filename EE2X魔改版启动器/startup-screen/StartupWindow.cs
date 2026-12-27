using System;
using System.Diagnostics;
using System.Drawing;
using System.Globalization;
using System.IO;
using System.Text;
using System.Threading;
using System.Threading.Tasks;
using System.Windows.Forms;
using System.Xml;
using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.WinForms;

internal static class EntryPoint
{
    private static StreamWriter launchReport;

    [STAThread]
    public static void Main(string[] arguments)
    {
        if (Array.IndexOf(arguments, "--report-game-pid") >= 0)
        {
            launchReport = new StreamWriter(Console.OpenStandardOutput(), new UTF8Encoding(false));
            launchReport.AutoFlush = true;
        }

        NativeWindows.SetProcessDPIAware();
        Application.EnableVisualStyles();
        Application.SetCompatibleTextRenderingDefault(false);

        string assets = AppDomain.CurrentDomain.BaseDirectory;
        DirectoryInfo folder = new DirectoryInfo(assets).Parent;
        if (folder == null || !File.Exists(Path.Combine(folder.FullName, "EE2X.exe")))
        {
            ShowLaunchError("启动界面应安装在《Empire Earth II》游戏目录下。");
            return;
        }

        bool first;
        using (var launchLock = new Mutex(true, @"Local\EE2X.Yuanhang.StartupWindow", out first))
        {
            if (!first)
            {
                if (launchReport != null) ShowLaunchError("魔改版启动界面已在运行。");
                return;
            }
            try
            {
                WindowInfo existing = NativeWindows.FindGame(folder.FullName);
                if (existing != null)
                {
                    NativeWindows.SetForegroundWindow(existing.Handle);
                    if (launchReport != null) ShowLaunchError("游戏已在运行。");
                    return;
                }

                // 从主启动器点击开始时始终先显示新动画；直开辅助程序仍保留原设置行为。
                if (launchReport == null && !AutoStartsGame(Path.Combine(folder.FullName, "UnofficialVersionConfig.txt")))
                {
                    StartGame(folder.FullName);
                    return;
                }

                Application.Run(new StartupWindow(folder.FullName, assets));
            }
            catch (Exception error)
            {
                ShowLaunchError(error.Message);
            }
        }
    }

    private static bool AutoStartsGame(string file)
    {
        string value = null;
        if (File.Exists(file))
        {
            foreach (string line in File.ReadLines(file))
            {
                string[] pair = line.Split(new[] { '=' }, 2);
                if (pair.Length == 2 && pair[0].Trim().Equals("AlwaysShowLauncherWindow",
                    StringComparison.OrdinalIgnoreCase)) value = pair[1].Trim().TrimEnd(';').Trim();
            }
        }
        return value == "0";
    }

    public static Process StartGame(string directory, bool startHidden = false)
    {
        var parameters = new ProcessStartInfo(Path.Combine(directory, "EE2X.exe"));
        parameters.WorkingDirectory = directory;
        parameters.UseShellExecute = true;
        if (startHidden) parameters.WindowStyle = ProcessWindowStyle.Hidden;
        Process child = Process.Start(parameters);
        if (child == null) throw new InvalidOperationException("Windows 未返回游戏进程。");
        SendReport("pid=" + child.Id.ToString(System.Globalization.CultureInfo.InvariantCulture));
        return child;
    }

    public static void ShowLaunchError(string message)
    {
        if (launchReport != null)
        {
            SendReport("error=" + message.Replace('\r', ' ').Replace('\n', ' '));
        }
        else
        {
            MessageBox.Show(message, StartupWindow.Title, MessageBoxButtons.OK, MessageBoxIcon.Error);
        }
    }

    private static void SendReport(string line)
    {
        if (launchReport == null) return;
        try { launchReport.WriteLine(line); }
        catch (IOException) { }
    }
}

internal sealed class StartupWindow : Form
{
    internal const string Title = "地球帝国魔改版";
    private const string SplashTitle = "Empire Earth II: Unofficial Version 1.7 - Launcher";
    private const string SplashClass = "UP16_WebUi_Window";
    private const int AnimationMilliseconds = 3000;
    private const int HandoffFadeMilliseconds = 240;
    private const string BackgroundHost = "ee2x-startup-assets.example";
    private readonly string gameDirectory;
    private readonly string assetDirectory;
    private readonly WebView2 browser;
    private readonly System.Windows.Forms.Timer timer;
    private readonly Stopwatch elapsed = new Stopwatch();
    private Process launcher;
    private IntPtr coveredSplash;
    private LegacySplashWatch splashWatch;
    private long fadeStartedAt = -1;
    private int gameWindowPid;
    private bool navigationStarted;

    public StartupWindow(string gameDirectory, string assetDirectory)
    {
        this.gameDirectory = gameDirectory;
        this.assetDirectory = assetDirectory;
        Text = Title;
        FormBorderStyle = FormBorderStyle.None;
        StartPosition = FormStartPosition.Manual;
        BackColor = Color.FromArgb(11, 9, 7);
        TopMost = true;
        ShowInTaskbar = true;
        Opacity = 0;
        KeyPreview = true;
        Rectangle screen = Screen.FromPoint(Cursor.Position).WorkingArea;
        Size = new Size(Math.Min(864, screen.Width), Math.Min(600, screen.Height));
        Location = new Point(screen.Left + (screen.Width - Width) / 2,
            screen.Top + (screen.Height - Height) / 2);
        browser = new WebView2 { Dock = DockStyle.Fill, DefaultBackgroundColor = BackColor };
        Controls.Add(browser);
        Shown += InitializeScreen;
        KeyDown += delegate(object sender, KeyEventArgs e)
        {
            if (e.KeyCode == Keys.Escape && launcher != null) Close();
        };
        timer = new System.Windows.Forms.Timer { Interval = 55 };
        timer.Tick += WatchWindows;
    }

    private async void InitializeScreen(object sender, EventArgs args)
    {
        try
        {
            string markup = File.ReadAllText(Path.Combine(assetDirectory, "魔改版启动界面.svg"));
            var svg = new XmlDocument { PreserveWhitespace = true, XmlResolver = null };
            svg.LoadXml(markup);
            bool portrait = IsPortrait(svg.DocumentElement);
            SizeForDisplay(portrait);
            WriteTrace("startup-layout " + (portrait ? "portrait " : "landscape ") + Width + "x" + Height);
            string profile = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),
                "EE2X魔改版启动界面");
            var environment = await CoreWebView2Environment.CreateAsync(null, Path.Combine(profile, "WebView2"));
            await browser.EnsureCoreWebView2Async(environment);
            if (IsDisposed) return;
            browser.CoreWebView2.Settings.AreDevToolsEnabled = false;
            browser.CoreWebView2.Settings.AreDefaultContextMenusEnabled = false;
            SetDailyBackground(svg, portrait, profile);
            browser.NavigationCompleted += ShowAndLaunch;
            browser.NavigateToString("<!doctype html><html lang='zh-CN'><meta charset='utf-8'>" +
                "<style>html,body{margin:0;background:#0b0907;width:100%;height:100%;overflow:hidden}body>svg{display:block;width:100%;height:100%}html:not(.playing) svg *{animation-play-state:paused!important}</style>" +
                svg.OuterXml + "</html>");
        }
        catch (Exception error)
        {
            WriteTrace("webview-fallback " + error.GetType().Name + " " + error.Message);
            LaunchOriginal(false);
        }
    }

    private async void ShowAndLaunch(object sender, CoreWebView2NavigationCompletedEventArgs args)
    {
        if (navigationStarted || IsDisposed) return;
        navigationStarted = true;
        if (!args.IsSuccess)
        {
            WriteTrace("navigation-fallback " + args.WebErrorStatus);
            LaunchOriginal(false);
            return;
        }
        Opacity = 1;
        await StartAnimation();
        WriteTrace("svg-visible");
        await Task.Delay(AnimationMilliseconds);
        if (IsDisposed) return;
        WriteTrace("animation-prelude-complete");
        LaunchOriginal(true);
    }

    private async Task StartAnimation()
    {
        try
        {
            await browser.ExecuteScriptAsync("document.documentElement.classList.add('playing')");
        }
        catch (System.Runtime.InteropServices.COMException error)
        {
            WriteTrace("animation-control " + error.GetType().Name);
        }
    }

    private static bool IsPortrait(XmlElement svg)
    {
        string[] view = svg.GetAttribute("viewBox")
            .Split(new[] { ' ', '\t', '\r', '\n', ',' }, StringSplitOptions.RemoveEmptyEntries);
        double width, height;
        return view.Length == 4
            && double.TryParse(view[2], NumberStyles.Float, CultureInfo.InvariantCulture, out width)
            && double.TryParse(view[3], NumberStyles.Float, CultureInfo.InvariantCulture, out height)
            && width > 0 && height > width;
    }

    private void SetDailyBackground(XmlDocument svg, bool portrait, string profile)
    {
        var fallback = svg.SelectSingleNode("//*[@id='startup-background' and local-name()='image']")
            as XmlElement;
        if (fallback == null) return;

        string folder = Path.Combine(assetDirectory, DailyBackground.FolderName);
        string name = DailyBackground.Select(folder, DailyBackground.StatePath(profile, assetDirectory), DateTime.Today);
        if (name == null)
        {
            WriteTrace("daily-background embedded");
            return;
        }

        try
        {
            browser.CoreWebView2.SetVirtualHostNameToFolderMapping(BackgroundHost, folder,
                CoreWebView2HostResourceAccessKind.DenyCors);
        }
        catch (System.Runtime.InteropServices.COMException)
        {
            WriteTrace("daily-background embedded");
            return;
        }

        string url = "https://" + BackgroundHost + "/" + Uri.EscapeDataString(name);
        var image = (XmlElement)fallback.CloneNode(false);
        image.RemoveAttribute("id");
        image.SetAttribute("href", url);
        if (portrait)
        {
            image.SetAttribute("class", "battlefield daily-scene");
            image.SetAttribute("x", "-20");
            image.SetAttribute("y", "-1");
            image.SetAttribute("width", "760");
            image.SetAttribute("height", "980");
            image.SetAttribute("preserveAspectRatio", "xMidYMin slice");
        }
        fallback.ParentNode.InsertAfter(image, fallback);
        WriteTrace("daily-background " + name);

        if (!String.IsNullOrEmpty(Environment.GetEnvironmentVariable("EE2X_YUANHANG_STARTUP_TRACE")))
        {
            browser.CoreWebView2.WebResourceResponseReceived += delegate(object sender,
                CoreWebView2WebResourceResponseReceivedEventArgs args)
            {
                if (String.Equals(args.Request.Uri, url, StringComparison.Ordinal))
                    WriteTrace("daily-background-response " + args.Response.StatusCode);
            };
        }
    }

    private void SizeForDisplay(bool portrait)
    {
        int dpi = Math.Max(96, (int)NativeWindows.GetDpiForWindow(Handle));
        Rectangle area = Screen.FromHandle(Handle).WorkingArea;
        int width = Math.Min((864 * dpi + 48) / 96, area.Width);
        int height = Math.Min((600 * dpi + 48) / 96, area.Height);
        if (portrait)
        {
            int unit = Math.Min((120 * dpi + 48) / 96, Math.Min(area.Width / 3, area.Height / 4));
            width = 3 * unit;
            height = 4 * unit;
        }
        Bounds = new Rectangle(area.Left + (area.Width - width) / 2,
            area.Top + (area.Height - height) / 2, width, height);
    }

    private void LaunchOriginal(bool track)
    {
        try
        {
            launcher = EntryPoint.StartGame(gameDirectory, track);
            if (track)
            {
                splashWatch = new LegacySplashWatch(launcher.Id, SplashClass, SplashTitle, SuppressSplash);
                elapsed.Start();
                timer.Start();
            }
            WriteTrace("native-launch " + launcher.Id);
            if (!track) Close();
        }
        catch (Exception error)
        {
            Close();
            EntryPoint.ShowLaunchError(error.Message);
        }
    }

    private void WatchWindows(object sender, EventArgs args)
    {
        long now = elapsed.ElapsedMilliseconds;
        if (fadeStartedAt >= 0)
        {
            double remaining = 1.0 - (double)(now - fadeStartedAt) / HandoffFadeMilliseconds;
            if (remaining <= 0)
            {
                WriteTrace("game-handoff " + gameWindowPid);
                Close();
                return;
            }

            Opacity = remaining * remaining;
            return;
        }

        var found = NativeWindows.FindLaunchWindows(launcher.Id, gameDirectory, SplashClass, SplashTitle);
        if (found.Splash != null) SuppressSplash(found.Splash);
        if (found.Interactive != null)
        {
            WriteTrace("native-dialog " + found.Interactive.Class);
            Close();
            return;
        }

        if (found.Game != null)
        {
            // 旧启动窗口已单独屏蔽，游戏窗口可见后直接淡出新界面。
            fadeStartedAt = elapsed.ElapsedMilliseconds;
            gameWindowPid = found.Game.Pid;
            timer.Interval = 16;
            WriteTrace("game-fade-start " + gameWindowPid);
            return;
        }

        if ((launcher.HasExited && now >= 1800) || now >= 40000)
        {
            WriteTrace("native-fallback");
            Close();
        }
    }

    private void SuppressSplash(WindowInfo splash)
    {
        if (splashWatch.Suppress(splash.Handle))
        {
            if (splash.Handle != coveredSplash)
            {
                coveredSplash = splash.Handle;
                WriteTrace("native-splash-suppressed " + splash.Pid + " initially-visible=" + splash.Visible);
            }
            return;
        }

        Rectangle window = splash.Bounds;
        int width = Math.Max(Width, window.Width);
        int height = Math.Max(Height, window.Height);
        var cover = new Rectangle(window.Left + (window.Width - width) / 2,
            window.Top + (window.Height - height) / 2, width, height);
        // 只调整新界面的 Z 顺序和范围，覆盖旧画面，也兼容不同的系统缩放比例。
        if (splash.Handle != coveredSplash || !Bounds.Contains(window) || !NativeWindows.IsAbove(Handle, splash.Handle))
        {
            NativeWindows.PlaceOnTop(Handle, cover);
            if (splash.Handle != coveredSplash)
            {
                coveredSplash = splash.Handle;
                WriteTrace("native-splash-covered " + splash.Pid + " " +
                    NativeWindows.IsAbove(Handle, splash.Handle) + " full=" + Bounds.Contains(window));
            }
        }
    }

    protected override void OnFormClosed(FormClosedEventArgs args)
    {
        timer.Dispose();
        if (splashWatch != null) splashWatch.Close(restoreWindow: fadeStartedAt < 0);
        if (launcher != null) launcher.Dispose();
        base.OnFormClosed(args);
    }

    private static void WriteTrace(string step)
    {
        string path = Environment.GetEnvironmentVariable("EE2X_YUANHANG_STARTUP_TRACE");
        if (String.IsNullOrEmpty(path)) return;
        try { File.AppendAllText(path, DateTime.Now.ToString("HH:mm:ss.fff") + " " + step + Environment.NewLine); }
        catch (IOException) { }
        catch (UnauthorizedAccessException) { }
    }
}
