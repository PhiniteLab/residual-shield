# Security

Report a vulnerability through a [private report](https://github.com/PhiniteLab/residual-shield/security/advisories/new).
Please do not open an issue for it. You get an answer in the same place.

The latest release is supported.

What to know before you run it:

- `uavsim serve`, `npm run dev` and `docker compose up` listen on this computer only.
- The server has no login. Anyone who can reach its port can start and steer a simulation, so keep `--host 0.0.0.0` to networks you trust.
- This is a simulator. It is not made or checked for flying a real aircraft.
