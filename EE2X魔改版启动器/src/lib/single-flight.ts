// 轮询、手动刷新和网络恢复共享同一次读取，失败后允许下一次重新读取。
export function singleFlight<T>(load: () => Promise<T>): () => Promise<T> {
  let pending: Promise<T> | null = null;
  return () => {
    if (!pending) {
      pending = Promise.resolve().then(load).finally(() => {
        pending = null;
      });
    }
    return pending;
  };
}
