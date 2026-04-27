# Poll

Hızlı, küçük bir oylama aracı (8 kişilik grup için).

## Çalıştırma

```bash
npm install
npm run dev
```

- Oylar: http://localhost:5173
- Admin: http://localhost:5173/?admin

Ağdaki diğer cihazlardan açmak için bilgisayarın yerel IP'si üzerinden `http://<IP>:5173` (Vite `host: true` açık).

## Notlar
- State bellekte tutulur, sunucu yeniden başlarsa sıfırlanır.
- Admin anahtarı kod içinde `admin` (server/index.js içinde `ADMIN_KEY`).
- WebSocket: `/ws` Vite tarafından `:3001`'e proxy'lenir.
