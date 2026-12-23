# Real-device and network checks

Status: not yet run. Automated tests use simulated cameras on Linux, so these checks cover what they
cannot: real permission prompts, real Safari and real networks. 0.1.0 was approved for npm without
them. Record results at the bottom, and fix what they find in a later release.

## 1. Devices, with the demo

Cameras need HTTPS on a phone, so open the demo through a tunnel. Follow
[Configuration and tunnels](../apps/demo/README.md#configuration-and-tunnels), then open the tunnel
address on both devices. Keep them on the same Wi-Fi: the demo has no TURN server.

Use the iPhone with a computer first. Repeat with Safari on a Mac, and with Chrome on Android if
you have one.

| # | Do this | Expect |
| --- | --- | --- |
| D1 | Join the same room, start the call on both and allow access | Both show "Connected." with video both ways |
| D2 | Speak on each device | Sound plays on the other without an extra tap |
| D3 | Press Mute, speak, then unmute | Sound stops, then returns |
| D4 | Press Leave | The camera light or indicator turns off on that device |
| D5 | Rejoin and call again, three times | Every call connects |
| D6 | Decline camera access and start | A clear message; no camera indicator; the other device is not stuck |
| D7 | On the phone, switch to another app for 10 seconds and return | The call continues or reconnects, or ends with a message |
| D8 | Lock the phone for 30 seconds and unlock it | Same as D7 |
| D9 | On the computer, unplug a USB camera or headset during a call | No crash; Leave still works |

## 2. Networks and screen sharing, with the deployment app

This needs the [deployment app](https://github.com/peerweavejs/peerweave-deployment-example) on a
public server with its TURN service. Its
[production guide](https://github.com/peerweavejs/peerweave-deployment-example/blob/main/docs/webrtc-production.md)
covers the setup. **Stats** in a call shows the route; `relay` in it means TURN is carrying the call.

| # | Do this | Expect |
| --- | --- | --- |
| N1 | Call between home Wi-Fi and a phone on mobile data | Connects; note the route |
| N2 | Repeat N1 with `PEERWEAVE_ICE_POLICY=relay` on the server | Connects; the route shows `relay` |
| N3 | Call from a restricted network, such as an office or hotel | Connects; note the route and protocol |
| N4 | During a call, switch the phone from Wi-Fi to mobile data | Reconnects within a few seconds, or ends with a message |
| N5 | Share a screen from Safari on a Mac, then stop it from the browser's own control | The other side sees the screen, then the camera again |
| N6 | Press Share screen on the phone | If the browser cannot share, a message appears and the call continues |

Set `PEERWEAVE_ICE_POLICY` back to `all` after N2.

## Results

| Date | Check | Device and OS | Browser | Network and route | Result |
| --- | --- | --- | --- | --- | --- |
