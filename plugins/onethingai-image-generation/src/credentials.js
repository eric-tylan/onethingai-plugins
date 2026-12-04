const CREDENTIAL_KEY = 'onethingai.apiKey';

export class MemoryCredentialStore {
  #values = new Map();

  async get(key) { return this.#values.get(key); }
  async set(key, value) { this.#values.set(key, value); }
  async delete(key) { this.#values.delete(key); }
}

export class CredentialManager {
  constructor(store) {
    if (!store || typeof store.get !== 'function' || typeof store.set !== 'function') {
      throw new TypeError('需要提供符合凭据存储接口的对象');
    }
    this.store = store;
  }

  async getApiKey() {
    const value = await this.store.get(CREDENTIAL_KEY);
    if (!value || typeof value !== 'string') throw new Error('未配置 OneThingAI API 密钥');
    return value;
  }

  async setApiKey(value) {
    if (typeof value !== 'string' || !value.trim()) throw new Error('API 密钥不能为空');
    await this.store.set(CREDENTIAL_KEY, value.trim());
  }

  async clearApiKey() {
    if (typeof this.store.delete === 'function') await this.store.delete(CREDENTIAL_KEY);
  }
}

export { CREDENTIAL_KEY };
