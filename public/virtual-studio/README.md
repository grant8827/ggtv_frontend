# Virtual studio library

Built-in backgrounds and desks offered on Studio → Virtual Studio.

1. Put background pictures (JPG, PNG or WebP, ideally 1920×1080) in `backgrounds/`.
2. Put desks (PNG or WebP with a transparent background, ideally 1920 px wide) in `desks/`.
3. List each file in `library.json` with the name shown in the studio:

```json
{
  "backgrounds": [{ "name": "News set", "file": "news-set.jpg" }],
  "desks": [{ "name": "Glass desk", "file": "glass-desk.png" }]
}
```

Hosts can also upload their own pictures from the Virtual Studio tab; those are stored on the server.
