# Compare and parameter diff

Two ways to look at several logs at once:

- **Compare flights**: the same measurements on every flight, with what changed between them and whether the results got better or worse.
- **Side by side**: any two logs (or two pages of the same log) next to each other, each with its own timeline, zoom and cursor.

And the **Parameter diff** for logs and QGroundControl `.params` files.

## Compare flights

### Choosing the flights

Every open log is a card with its colour (the same colour in every chart and table of the page), date, airborne time and firmware. Untick a card to leave that flight out. One flight is the **reference**: press *Set as reference* on another card to change it. The page recomputes by itself.

Selected `.params` files take part in the parameter comparison.

### What changed

The filter, gain, motor and logging parameters (`IMU_GYRO_*`, `MC_*RATE_*`, `MC_*_P`, `MPC_THR_HOVER`, `CA_ROTOR*`, `SDLOG_PROFILE`…) that differ between the flights, side by side. If none differ, the page says so: the differences in the results then come from the flights themselves (wind, payload, battery, manoeuvres).

### Results

One table, grouped:

- **Flight**: firmware, airborne time, time per flight mode, quiet hover analysed, mean tilt in quiet hover (a wind proxy: compare flights in similar conditions).
- **Vibration & noise**: gyro logging rate, gyro vibration 30–75 Hz, dominant vibration frequency, accelerometer vibration metric, accel Z above 30 Hz. With the gyro logged below 150 Hz the vibration cannot be measured and is left empty.
- **Control**: 2–6 Hz oscillation, attitude error RMS, rate-loop phase and gain margins (when the flight has stick doublets, see [Rate loop](Rate-loop.md)), gyro filter delay at 10 Hz.
- **Thrust & motors**: hover thrust, hover thrust normalised on the motor battery voltage, motor battery voltage in hover, largest motor deviation, saturation, maximum tilt.
- **System**: logger dropouts and time lost, controller logging rate, CPU load.

Each value has a bar (to compare magnitudes at a glance) and, on the flights other than the reference, its change: an arrow, the difference (percent, or absolute for angles, times and frequencies) and a colour, **green** when better and **red** when worse by more than 5 %. Metrics without a "better" direction (hover thrust, delays, tilt) are not coloured. Vibration and tracking are measured on quiet hover only, so manoeuvres do not skew the comparison. *CSV* exports the table.

### Spectra and curves

Roll and pitch gyro spectra in quiet hover, hover thrust and motor battery voltage against the time since takeoff, all flights overlaid (the reference thicker).

### All parameter differences

Collapsed at the bottom: every parameter that differs, searchable.

Typical use: fly the same manoeuvre with different filters or gains, open the logs together, set the old flight as reference and read the colours.

## Side by side

Press **Side by side** in the title bar. The window splits in two panes:

- the left pane follows the log tab and the page selected in the navigation, as usual;
- the right pane has its own **log** and **page** selectors at the top: by default it shows the same page as the left one (*Same page as the left pane*), or pick another page, for example Tracking of one log next to Vibration of the same log.

Each pane has its own timeline, zoom, cursor and scroll position; charts switch to one column to fit. Close it with the × in the right pane or the *Side by side* button again. On narrow windows the button is disabled.

## Parameter diff

Parameters that differ between the selected logs and `.params` files, side by side with their descriptions. *Include parameters missing from some sets* also lists parameters present in only some of the sets (for example between firmware versions).
