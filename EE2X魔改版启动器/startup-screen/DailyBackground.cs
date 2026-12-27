using System;
using System.Collections.Generic;
using System.Drawing;
using System.Drawing.Imaging;
using System.Globalization;
using System.IO;
using System.Runtime.InteropServices;
using System.Security.Cryptography;
using System.Text;

internal static class DailyBackground
{
    internal const string FolderName = "backgrounds";

    public static string StatePath(string profileDirectory, string assetDirectory)
    {
        string normalized = Path.GetFullPath(assetDirectory).TrimEnd(Path.DirectorySeparatorChar)
            .ToUpperInvariant();
        using (var hash = SHA256.Create())
        {
            string key = BitConverter.ToString(hash.ComputeHash(Encoding.UTF8.GetBytes(normalized)))
                .Replace("-", "");
            return Path.Combine(profileDirectory, "daily-background-" + key + ".txt");
        }
    }

    public static string Select(string directory, string statePath, DateTime localDay)
    {
        try
        {
            return SelectCore(directory, statePath, localDay);
        }
        catch (IOException) { return null; }
        catch (UnauthorizedAccessException) { return null; }
    }

    private static string SelectCore(string directory, string statePath, DateTime localDay)
    {
        string today = localDay.ToString("yyyy-MM-dd", CultureInfo.InvariantCulture);
        string[] saved = File.Exists(statePath) ? File.ReadAllLines(statePath) : new string[0];
        string previous = saved.Length == 2 ? saved[1] : "";
        var candidates = new List<string>();
        if (Directory.Exists(directory))
        {
            foreach (string file in Directory.EnumerateFiles(directory))
            {
                string extension = Path.GetExtension(file);
                if (extension.Equals(".jpg", StringComparison.OrdinalIgnoreCase) ||
                    extension.Equals(".jpeg", StringComparison.OrdinalIgnoreCase) ||
                    extension.Equals(".png", StringComparison.OrdinalIgnoreCase))
                    candidates.Add(file);
            }
        }

        // 只从实际枚举到的图片中匹配记录，避免读取背景目录之外的路径。
        string previousFile = candidates.Find(file =>
            Path.GetFileName(file).Equals(previous, StringComparison.OrdinalIgnoreCase));
        if (saved.Length == 2 && saved[0] == today)
            return CanReadImage(previousFile) ? Path.GetFileName(previousFile) : null;

        if (previousFile != null) candidates.Remove(previousFile);
        string selected = null;
        var random = new Random();
        while (candidates.Count > 0)
        {
            int index = random.Next(candidates.Count);
            string candidate = candidates[index];
            if (CanReadImage(candidate))
            {
                selected = candidate;
                break;
            }
            candidates.RemoveAt(index);
        }
        if (selected == null && CanReadImage(previousFile)) selected = previousFile;

        string name = selected == null ? null : Path.GetFileName(selected);
        // 写入失败时回到内置背景，避免每次启动都重新抽到不同的图。
        SaveState(statePath, today, name);
        return name;
    }

    private static bool CanReadImage(string file)
    {
        if (file == null) return false;
        try
        {
            using (var stream = File.OpenRead(file))
            using (var image = Image.FromStream(stream, false, true))
                return image.RawFormat.Guid == ImageFormat.Jpeg.Guid ||
                    image.RawFormat.Guid == ImageFormat.Png.Guid;
        }
        catch (IOException) { return false; }
        catch (UnauthorizedAccessException) { return false; }
        catch (ArgumentException) { return false; }
        catch (OutOfMemoryException) { return false; } // GDI+ 也用此异常报告无法识别的图片。
        catch (ExternalException) { return false; }
    }

    private static void SaveState(string statePath, string day, string name)
    {
        Directory.CreateDirectory(Path.GetDirectoryName(statePath));
        string temporary = statePath + "." + Guid.NewGuid().ToString("N") + ".tmp";
        try
        {
            File.WriteAllLines(temporary, new[] { day, name ?? "" }, new UTF8Encoding(false));
            if (File.Exists(statePath)) File.Replace(temporary, statePath, null);
            else File.Move(temporary, statePath);
        }
        finally
        {
            File.Delete(temporary);
        }
    }
}
