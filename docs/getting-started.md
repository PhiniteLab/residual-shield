# Getting started

You need Python 3.10 or newer. It runs on Linux, macOS and Windows; only a full fair-comparison campaign needs Linux, macOS or WSL. Node.js is needed for the live 3D view only.

## Look first

The [live demo](https://phinitelab.github.io/residual-shield/demo/) runs in the browser and needs no installation. It replays recorded simulations: a take-off from the runway, then a straight leg and a circle, with each of the three controllers in turn. The other two stay visible as thin traces.

## Install and fly

```bash
python -m venv .venv
. .venv/bin/activate              # Windows: .venv\Scripts\activate
pip install "git+https://github.com/PhiniteLab/residual-shield"

uavsim fly --wind-e 8
```

The second command flies one minute in a wind of 8 m/s towards east and prints a summary:

```text
controller      fixed_matlab_autopilot
profile         loiter_orbit
wind            north 0, east 8, turbulence 0 m/s
flown           60.0 s
path error      40.5 m RMS, 93.1 m max, from 17.8 s on
                2.5 m mean over the last 20 s
altitude error  80.4 m RMS, climb included
airspeed error  8.2 m/s RMS
load factor     8.0 g max
```

The first path error is large because it includes the turn into the circle. The mean over the last 20 s shows how well the aircraft then holds the circle.

Other things to try:

```bash
uavsim fly --wind-e 8 --turbulence 1 --controller sharq_hjb
uavsim fly --wind-e 8 --csv flight.csv
```

`flight.csv` holds position, attitude, commands, actuator positions and the path error at every step. All options are on the page [Command line](cli.md).

## Live 3D view

It needs the repository and Node.js 20 or newer.

```bash
git clone https://github.com/PhiniteLab/residual-shield
cd residual-shield
python -m venv .venv
. .venv/bin/activate
pip install .
cd web
npm ci
npm run dev
```

The browser opens `http://localhost:3000`. Press **Start**: the page starts the simulator and the aircraft takes off. Change the controller or the wind at any time. The page [Web interface](frontend.md) explains the panels.

`npm run dev` runs the simulator with `.venv/bin/python` of the repository if it exists, otherwise with the program named in the environment variable `PYTHON`, otherwise with `python3`. If you prefer to start it yourself, run `uavsim serve` in another terminal; the page finds it.

## With Docker

```bash
git clone https://github.com/PhiniteLab/residual-shield
cd residual-shield
docker compose up
```

Then open `http://localhost:3000`. Both ports are open to your computer only.

## Next

- [Concepts](concepts.md): how one simulation step works.
- [Gymnasium and your own controller](gymnasium.md): fly your own code.
- [Fair comparison](fair-comparison.md): what the controllers gain, measured on equal terms.

## If something fails

| You see | Do this |
| --- | --- |
| `uavsim: command not found` | Activate the environment again: `. .venv/bin/activate` |
| The page says that the backend is not reachable | Run `uavsim serve` and read its message. Port 8000 may be in use. |
| The page does not update after you save a file | Start it with `DISABLE_HMR=true npm run dev` and reload by hand |
| The 3D view stays empty | The browser needs WebGL; check `chrome://gpu` or try another browser |
| The simulator runs on another port or computer | Set `VITE_BACKEND_WS_URL=ws://host:port/ws/uav-digital-twin` before `npm run dev` |
