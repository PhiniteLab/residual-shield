<p align="center">
  <a href="https://phinitelab.github.io/residual-shield/demo/"><img src="assets/hero.jpg" alt="A small fixed-wing aircraft on its route in the live 3D view" width="100%"></a>
</p>

<h1 align="center">Residual Shield</h1>

<p align="center">
  <b>An open flight simulator for fixed-wing drones, made for testing controllers that sit on top of an autopilot.</b><br>
  Wind, turbulence, a live 3D view, a Gymnasium environment, and a fair comparison built in.
</p>

<p align="center">
  <a href="https://github.com/PhiniteLab/residual-shield/actions/workflows/ci.yml"><img src="https://github.com/PhiniteLab/residual-shield/actions/workflows/ci.yml/badge.svg?branch=main" alt="Checks"></a>
  <a href="https://phinitelab.github.io/residual-shield/"><img src="https://github.com/PhiniteLab/residual-shield/actions/workflows/docs.yml/badge.svg?branch=main" alt="Documentation"></a>
  <img src="https://img.shields.io/badge/python-3.10%2B-blue" alt="Python 3.10 or newer">
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-Apache--2.0-blue" alt="License: Apache-2.0"></a>
  <a href="https://arxiv.org/abs/2606.01397"><img src="https://img.shields.io/badge/arXiv-2606.01397-b31b1b" alt="arXiv:2606.01397"></a>
</p>

<p align="center">
  <a href="https://phinitelab.github.io/residual-shield/demo/"><b>Live demo</b></a> ·
  <a href="https://phinitelab.github.io/residual-shield/">Documentation</a> ·
  <a href="https://arxiv.org/abs/2606.01397">Paper</a> ·
  <a href="https://github.com/PhiniteLab/residual-shield/discussions">Questions</a>
</p>

## Fly now

**In the browser:** open the [live demo](https://phinitelab.github.io/residual-shield/demo/). Nothing to install.

**On your computer,** with Python 3.10 or newer:

```bash
pip install "git+https://github.com/PhiniteLab/residual-shield"
uavsim fly --wind-e 8
```

This flies one minute in a wind of 8 m/s and prints how well the aircraft kept to its path. Add `--csv flight.csv` to get every step.

![Take-off, then over the lake along the figure-eight route](assets/demo.webp)

<sub>Recorded simulation: take-off from the real runway of Page, Arizona, then the figure eight beside Lake Powell in a crosswind.</sub>

## What you can do

- **Test your own controller** in a few lines of Python. It gets the same routes, wind and gusts as every other controller.
- **Train a policy** in the Gymnasium environment `uavsim/PathFollow-v0`.
- **Watch it live in 3D** over a real place, the airport at Lake Powell in Arizona, and change wind and controller in flight.
- **Choose the route:** circle, figure eight, racetrack, survey lines, spiral, or [draw your own on the map](docs/routes.md).
- **Look inside.** The aircraft, the autopilot and both supervisors are plain, typed Python. No compiled core.
- **Repeat the results.** Every number of the comparison comes from a stored file, and one command computes the verdict again.

| Operator view: instruments, charts, controls | Cinematic view |
| --- | --- |
| ![Operator view](assets/operator.jpg) | ![Cinematic view](assets/cinematic.jpg) |

## How it works

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="assets/architecture-dark.svg">
  <img src="assets/architecture-light.svg" alt="The route gives commands, the supervisor shifts them a little, the autopilot flies the aircraft, and the measured state goes back to all three">
</picture>

The autopilot always flies the aircraft. A supervisor may only shift what it is asked to do: airspeed, altitude and heading, each by a small amount. That keeps a learning controller away from the control surfaces and makes every decision easy to read. Two supervisors come with the simulator as examples: tabular Q-learning, and the HJB (Hamilton-Jacobi-Bellman) supervisor of the paper.

## Bring your own controller

```python
from uavsim.fair_comparison.design import ARMS, draw_scenarios
from uavsim.fair_comparison.flight import fly
from uavsim.policy import fly_policy

def controller(observation):                    # 16 numbers between -1 and 1
    return [0.0, 0.0, 15.0 * observation[3]]    # turn the nose into the wind

route = draw_scenarios()[0]
print(fly(route, ARMS["none"], seed=1).path_rms_m)                     # the autopilot alone
print(fly_policy(route, controller, seed=1, base="none").path_rms_m)   # with your controller
```

Or train one. Install the extra `rl` (`pip install "residual-shield[rl] @ git+https://github.com/PhiniteLab/residual-shield"`), then:

```python
import gymnasium
import uavsim.envs    # registers the environment

env = gymnasium.make("uavsim/PathFollow-v0", base="none")
observation, info = env.reset(seed=1)
observation, reward, terminated, truncated, info = env.step(env.action_space.sample())
```

With the default aircraft (`base="course"`), which already corrects for the wind, learning has little left to gain. `base="none"` drifts in the wind and leaves more to learn. [Observation, action, reward and good practice](docs/gymnasium.md)

## Does a supervisor help?

We asked this with a [protocol written before the flights](experiments/fair-comparison/PROTOCOL.md): 2,400 simulated flights, 24 routes, the same wind and gusts for everyone.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="assets/path-error-dark.svg">
  <img src="assets/path-error-light.svg" alt="Median path error on 24 routes: autopilot alone 10.9 m, Q-learning 10.7 m, HJB supervisor 11.0 m, crab-angle correction 2.7 m">
</picture>

- **The HJB supervisor of the paper gives no meaningful gain:** at best about 1% less path error than without it, and none against Q-learning. The goal set in advance was 10%.
- **A textbook remedy does.** Correcting the heading by the crab angle cuts the median error from 10.9 m to 2.7 m and wins on all 24 routes. It is now the default.
- The stored benchmark of the paper does not show better path tracking either; [here is why](experiments/paper-benchmark/README.md).

So there is a clear mark to beat. [How to enter your controller](docs/fair-comparison.md#test-your-controller) · [All results](experiments/fair-comparison/RESULTS.md) · [What we claim and what not](experiments/CLAIMS.md)

## Live 3D view on your computer

With Docker:

```bash
git clone https://github.com/PhiniteLab/residual-shield
cd residual-shield
docker compose up
```

Or with Python and Node.js 20 or newer, in the cloned folder:

```bash
pip install .
cd web
npm ci
npm run dev
```

Open `http://localhost:3000` and press **Start**. Everything listens on your computer only. [More ways to start, and what to do if it fails](docs/getting-started.md)

## Examples

Each takes less than a minute on a desktop computer. CI runs them on every push.

| Script | Shows |
| --- | --- |
| [`fly_a_route.py`](examples/fly_a_route.py) | the simulator in a few lines |
| [`compare_controllers.py`](examples/compare_controllers.py) | four controllers in the same wind |
| [`bring_your_own_controller.py`](examples/bring_your_own_controller.py) | your code on top of the autopilot |
| [`gymnasium_policy.py`](examples/gymnasium_policy.py) | a random and a zero policy in the environment |

## Good to know

- It is a simulation. Nothing was flown or tested on flight hardware, and the risk filter of the HJB supervisor is no safety certificate.
- It runs on Linux, macOS and Windows. Only repeating the full 2,400 flights needs Linux, macOS or WSL.
- The numbers of the paper still reproduce, see [REPRODUCIBILITY.md](REPRODUCIBILITY.md). [CHANGELOG.md](CHANGELOG.md) lists what was corrected since.

## Contributing

Ideas, bug reports and controllers are welcome: [CONTRIBUTING.md](CONTRIBUTING.md). Ask anything in the [discussions](https://github.com/PhiniteLab/residual-shield/discussions).

## Cite

This is the companion code of arXiv:2606.01397. The paper cites the repository under its former name, `pythalab-sharq-hjb-uav-command-supervision`.

```bibtex
@article{iscan2026sharqhjb,
  title   = {Autopilot-Preserving Residual Q-Learning with HJB-Inspired Finite-Action Risk Filtering for Fixed-Wing UAV Command Supervision},
  author  = {Iscan, Mehmet and Temiz, Batuhan},
  journal = {arXiv preprint arXiv:2606.01397},
  year    = {2026},
  doi     = {10.48550/arXiv.2606.01397},
  url     = {https://arxiv.org/abs/2606.01397}
}
```

## License

[Apache-2.0](LICENSE). [NOTICE](NOTICE) covers data and third-party parts. Aerial photos and heights: US Geological Survey.
