using System;
using System.Collections.Generic;
using System.Drawing;
using System.IO;
using System.Runtime.InteropServices;
using System.Text;

internal sealed class WindowInfo
{
    public IntPtr Handle;
    public int Pid;
    public string Class;
    public Rectangle Bounds;
    public bool Visible;
}

internal sealed class LaunchWindows
{
    public WindowInfo Splash;
    public WindowInfo Interactive;
    public WindowInfo Game;
}

internal static class NativeWindows
{
    private const string GameClass = "Empire Earth II: The Art of Supremacy";

    private delegate bool VisitWindow(IntPtr handle, IntPtr state);

    [StructLayout(LayoutKind.Sequential)]
    private struct NativeRect
    {
        public int Left, Top, Right, Bottom;
    }

    [DllImport("user32.dll")]
    public static extern bool SetProcessDPIAware();
    [DllImport("user32.dll")]
    public static extern uint GetDpiForWindow(IntPtr handle);
    [DllImport("user32.dll")]
    public static extern bool SetForegroundWindow(IntPtr handle);
    [DllImport("user32.dll")]
    private static extern bool EnumWindows(VisitWindow visitor, IntPtr state);
    [DllImport("user32.dll")]
    private static extern bool IsWindowVisible(IntPtr handle);
    [DllImport("user32.dll")]
    private static extern IntPtr GetForegroundWindow();
    [DllImport("user32.dll")]
    private static extern IntPtr GetWindow(IntPtr handle, uint command);
    [DllImport("user32.dll")]
    private static extern bool GetWindowRect(IntPtr handle, out NativeRect rect);
    [DllImport("user32.dll")]
    private static extern int GetWindowThreadProcessId(IntPtr handle, out int pid);
    [DllImport("user32.dll", CharSet = CharSet.Unicode)]
    private static extern int GetWindowText(IntPtr handle, StringBuilder title, int size);
    [DllImport("user32.dll", CharSet = CharSet.Unicode)]
    private static extern int GetClassName(IntPtr handle, StringBuilder name, int size);
    [DllImport("user32.dll")]
    private static extern bool SetWindowPos(IntPtr window, IntPtr insertAfter, int x, int y, int w, int h, uint options);
    [DllImport("kernel32.dll", SetLastError = true)]
    private static extern IntPtr OpenProcess(uint desiredAccess, bool inherit, int pid);
    [DllImport("kernel32.dll", CharSet = CharSet.Unicode, SetLastError = true)]
    private static extern bool QueryFullProcessImageName(IntPtr process, uint flags, StringBuilder path, ref int chars);
    [DllImport("kernel32.dll")]
    private static extern bool CloseHandle(IntPtr handle);

    public static bool IsAbove(IntPtr own, IntPtr other)
    {
        const uint previousWindow = 3;
        for (IntPtr current = GetWindow(other, previousWindow);
            current != IntPtr.Zero; current = GetWindow(current, previousWindow))
        {
            if (current == own) return true;
        }
        return false;
    }

    public static void PlaceOnTop(IntPtr own, Rectangle bounds)
    {
        const uint noActivate = 0x0010;
        SetWindowPos(own, new IntPtr(-1), bounds.X, bounds.Y, bounds.Width, bounds.Height, noActivate);
    }

    public static WindowInfo FindGame(string directory)
    {
        return FindLaunchWindows(0, directory, null, null).Game;
    }

    public static LaunchWindows FindLaunchWindows(int launcherPid, string directory,
        string splashClass, string splashTitle)
    {
        var result = new LaunchWindows();
        IntPtr foreground = GetForegroundWindow();
        string payloadDirectory = Path.Combine(directory, "Unofficial Patch Files") + Path.DirectorySeparatorChar;
        EnumWindows(delegate(IntPtr handle, IntPtr state)
        {
            if (!IsWindowVisible(handle)) return true;
            string className = ReadClass(handle);
            int pid;
            GetWindowThreadProcessId(handle, out pid);
            if (className == GameClass && result.Game == null)
            {
                string executable = ExecutablePath(pid);
                if (executable.StartsWith(payloadDirectory, StringComparison.OrdinalIgnoreCase) &&
                    Path.GetFileName(executable).Equals("EE2X.exe", StringComparison.OrdinalIgnoreCase))
                {
                    result.Game = Window(handle, pid, className);
                }
            }
            else if (launcherPid != 0 && pid == launcherPid)
            {
                WindowInfo splash = MatchSplash(handle, launcherPid, splashClass, splashTitle);
                if (splash != null)
                {
                    result.Splash = splash;
                }
                else if (handle == foreground)
                {
                    result.Interactive = Window(handle, pid, className);
                }
            }
            return true;
        }, IntPtr.Zero);
        return result;
    }

    public static WindowInfo MatchSplash(IntPtr handle, int launcherPid, string splashClass, string splashTitle)
    {
        int pid;
        GetWindowThreadProcessId(handle, out pid);
        if (pid != launcherPid || ReadClass(handle) != splashClass || ReadTitle(handle) != splashTitle)
            return null;
        WindowInfo item = Window(handle, pid, splashClass);
        if (item == null || Math.Abs(item.Bounds.Width * 5 - item.Bounds.Height * 6) > item.Bounds.Height / 3)
            return null;
        return item;
    }

    private static WindowInfo Window(IntPtr handle, int pid, string className)
    {
        NativeRect rect;
        if (!GetWindowRect(handle, out rect) || rect.Right - rect.Left < 160 ||
            rect.Bottom - rect.Top < 80) return null;
        return new WindowInfo
        {
            Handle = handle,
            Pid = pid,
            Class = className,
            Visible = IsWindowVisible(handle),
            Bounds = Rectangle.FromLTRB(rect.Left, rect.Top, rect.Right, rect.Bottom)
        };
    }

    private static string ReadClass(IntPtr handle)
    {
        var result = new StringBuilder(160);
        GetClassName(handle, result, result.Capacity);
        return result.ToString();
    }

    private static string ReadTitle(IntPtr handle)
    {
        var result = new StringBuilder(512);
        GetWindowText(handle, result, result.Capacity);
        return result.ToString();
    }

    private static string ExecutablePath(int pid)
    {
        IntPtr process = OpenProcess(0x1000, false, pid);
        if (process == IntPtr.Zero) return String.Empty;
        try
        {
            var result = new StringBuilder(2048);
            int length = result.Capacity;
            return QueryFullProcessImageName(process, 0, result, ref length) ?
                result.ToString() : String.Empty;
        }
        finally { CloseHandle(process); }
    }
}

internal sealed class LegacySplashWatch
{
    private const uint ObjectCreated = 0x8000;
    private const uint ObjectShown = 0x8002;
    private const int EmptyRegion = 1;
    private readonly int processId;
    private readonly string windowClass;
    private readonly string windowTitle;
    private readonly Action<WindowInfo> onSplash;
    private readonly WindowEvent onWindowEvent;
    private readonly IntPtr subscription;
    private readonly Dictionary<IntPtr, IntPtr> originalRegions = new Dictionary<IntPtr, IntPtr>();

    private delegate void WindowEvent(IntPtr hook, uint kind, IntPtr window, int objectId,
        int childId, uint threadId, uint timestamp);

    [DllImport("user32.dll")]
    private static extern IntPtr SetWinEventHook(uint first, uint last, IntPtr module,
        WindowEvent callback, int processId, uint threadId, uint flags);
    [DllImport("user32.dll")]
    private static extern bool UnhookWinEvent(IntPtr subscription);
    [DllImport("user32.dll")]
    private static extern int GetWindowRgn(IntPtr window, IntPtr region);
    [DllImport("user32.dll")]
    private static extern int SetWindowRgn(IntPtr window, IntPtr region, bool redraw);
    [DllImport("gdi32.dll")]
    private static extern IntPtr CreateRectRgn(int left, int top, int right, int bottom);
    [DllImport("gdi32.dll")]
    private static extern bool DeleteObject(IntPtr objectHandle);

    public LegacySplashWatch(int processId, string windowClass, string windowTitle, Action<WindowInfo> onSplash)
    {
        this.processId = processId;
        this.windowClass = windowClass;
        this.windowTitle = windowTitle;
        this.onSplash = onSplash;
        onWindowEvent = OnWindowEvent;
        // WINEVENT_OUTOFCONTEXT：由启动界面线程接收本次启动进程的公开窗口事件。
        subscription = SetWinEventHook(ObjectCreated, ObjectShown, IntPtr.Zero, onWindowEvent, processId, 0, 0);
    }

    private void OnWindowEvent(IntPtr hook, uint kind, IntPtr window, int objectId, int childId,
        uint threadId, uint timestamp)
    {
        if (window == IntPtr.Zero || objectId != 0 || childId != 0 ||
            (kind != ObjectCreated && kind != ObjectShown)) return;
        WindowInfo splash = NativeWindows.MatchSplash(window, processId, windowClass, windowTitle);
        if (splash != null) onSplash(splash);
    }

    public bool Suppress(IntPtr window)
    {
        IntPtr previous = CreateRectRgn(0, 0, 0, 0);
        if (previous == IntPtr.Zero) return false;
        int shape = GetWindowRgn(window, previous);
        if (shape == EmptyRegion)
        {
            DeleteObject(previous);
            return true;
        }

        IntPtr empty = CreateRectRgn(0, 0, 0, 0);
        if (empty == IntPtr.Zero || SetWindowRgn(window, empty, true) == 0)
        {
            if (empty != IntPtr.Zero) DeleteObject(empty);
            DeleteObject(previous);
            return false;
        }

        // 成功后 Windows 接管 empty。保留第一次设置前的区域，以便退出启动界面时恢复。
        if (shape == 0 || originalRegions.ContainsKey(window))
        {
            DeleteObject(previous);
            previous = IntPtr.Zero;
        }
        if (!originalRegions.ContainsKey(window)) originalRegions.Add(window, previous);
        return true;
    }

    public void Close(bool restoreWindow)
    {
        if (subscription != IntPtr.Zero) UnhookWinEvent(subscription);
        foreach (var entry in originalRegions)
        {
            if (restoreWindow &&
                NativeWindows.MatchSplash(entry.Key, processId, windowClass, windowTitle) != null &&
                SetWindowRgn(entry.Key, entry.Value, true) != 0)
                continue;
            if (entry.Value != IntPtr.Zero) DeleteObject(entry.Value);
        }
        originalRegions.Clear();
        GC.KeepAlive(onWindowEvent);
    }
}
