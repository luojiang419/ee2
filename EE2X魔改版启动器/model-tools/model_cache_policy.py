"""启动器背景磁盘缓存策略；不导入转换依赖，热启动可直接使用。"""
PINNED_MODELS = ('game99a', 'ticonderoga', 'type055', 'tu160', 'leopard2a6', 'f22', 'j20', 'f35', 'su57', 'hq9', 'shandong', 'x47')
CARRIER_ASSETS = ('type055a', 'type054a', 'j15', 'fujian', 'kj2000', 'support')
USER_MODEL_LIMIT = 10
CACHE_SCHEMA = 'install-model-cache-v1'
MODEL_ID_PATTERN = r'(?:game-[a-f0-9]{20}|local-[a-f0-9-]{36}|[a-z0-9]+)'
