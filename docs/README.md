# Residual Shield

An open flight simulator for fixed-wing drones, made for testing controllers that sit on top of an autopilot.

![The aircraft on its route in the live 3D view](../assets/hero.jpg)

**[Live demo](https://phinitelab.github.io/residual-shield/demo/)** · **[Get started](getting-started.md)** · **[Paper](https://arxiv.org/abs/2606.01397)**

The simulator has a rigid aircraft with 12 states, wind and gusts, actuator limits and a gain-scheduled autopilot. A *supervisor* may shift what the autopilot is asked to do: airspeed, altitude and heading, each by a small amount. It never moves a control surface itself. The supervisor can be yours, one of the two that come with it, or none.

![Route, supervisor, autopilot and aircraft in one loop](../assets/architecture-light.svg#gh-light-mode-only)
![Route, supervisor, autopilot and aircraft in one loop](../assets/architecture-dark.svg#gh-dark-mode-only)

Whether a supervisor helps is a question of measurement. The repository therefore includes a [comparison on equal terms](fair-comparison.md): the same routes, wind and gusts for every controller, with the rule for success written down before the flights.

## Where to go

| You want to | Read |
| --- | --- |
| fly within a minute | [Getting started](getting-started.md) |
| understand the loop and the words | [Concepts](concepts.md) |
| know what the built-in controllers do | [Controllers](controllers.md) |
| fly your own controller or train a policy | [Gymnasium and your own controller](gymnasium.md) |
| look up a command | [Command line](cli.md) |
| drive the simulator from another program | [WebSocket API](api-websocket.md) |
| see what the controllers gain | [Fair comparison](fair-comparison.md) |
| check the numbers of the paper | [Reproducing the paper](reproducing.md) |
| change the code | [Development](development.md) |

## What it is not

It is a simulation. Nothing here was flown, tested with flight hardware or certified, and no result is a promise about a real aircraft.
