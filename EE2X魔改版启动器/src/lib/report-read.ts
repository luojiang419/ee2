// 浏览器验收与原生战报读取采用相同的时限和有限重试规则。
export async function readReportJson<T>(url: string): Promise<T> {
  for (let attempt = 0; attempt < 2; attempt += 1) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 8000);
    try {
      const response = await fetch(url, { cache: "no-store", signal: controller.signal });
      if (!response.ok) throw new Error(`加载战报失败: HTTP ${response.status}`);
      return await response.json() as T;
    } catch (error) {
      const retryable = controller.signal.aborted || error instanceof TypeError;
      if (attempt !== 0 || !retryable) throw error;
    } finally {
      clearTimeout(timer);
    }
    await new Promise(resolve => setTimeout(resolve, 400));
  }
  throw new Error("战报读取失败");
}
