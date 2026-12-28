# Saarthi rover

A website that drives the 4-wheeled, 3D-printed Saarthi rover and its 4-servo arm over Bluetooth, by touch or by voice, and the ESP32 firmware that goes with it. Everything is free: no AI service, no key and no server.

## The two modes

Switch with the **Remote / Voice** button, or say "voice mode", "remote mode" or "switch mode".

| Mode | Look | What it does |
| --- | --- | --- |
| Remote | Arjuna: silver and crimson | A chariot wheel to drive and a slider for each servo. The microphone, if on, listens only for "stop" and the mode. |
| Voice | Krishna: blue and pitambari | Everything by voice: the wheels and all four servos by name. You can also type. |

The red **STOP** button and the word "stop" work in both. With no rover connected, the page moves a practice rover on the screen, so you can try it first.

The symbols move with the rover. In voice mode the chakra floats around the rover and spins with the wheels, the feather and the flute float beside it and go round with it, the feather sways with the arm, and notes rise from the flute while it listens. In remote mode the bow draws as the arm moves and shoots the way you drive, and the flags fly harder with speed. A chakra or an arrow sweeps past when the mode changes. A tablet set to reduce motion skips these animations.

## 1. Load the firmware

1. In Arduino IDE 2, add `https://espressif.github.io/arduino-esp32/package_esp32_index.json` under **File > Preferences > Additional boards manager URLs**, then install **esp32 by Espressif Systems** in the Boards Manager. No other library is needed.
2. Open `firmware/Saarthi_Rover_BLE/Saarthi_Rover_BLE.ino`, choose the board **DOIT ESP32 DEVKIT V1** and the port, and upload. If it stops at "Connecting...", hold the BOOT button.
3. This replaces the older Wi-Fi firmware. The wiring is the same.

| ESP32 pin | Goes to |
| --- | --- |
| GPIO 25, 26, 27 | L298N ENA, IN1, IN2 (left wheels on OUT1, OUT2) |
| GPIO 14, 32, 33 | L298N ENB, IN3, IN4 (right wheels on OUT3, OUT4) |
| GPIO 21, 22 | PCA9685 SDA, SCL |
| 3V3 | PCA9685 VCC |
| VIN | L298N 5V |
| GND | Every ground joined together |

PCA9685 channels: 0 base, 1 shoulder, 2 elbow, 3 gripper. The servos get 6 V on V+ from a buck converter of at least 3 A, never from the ESP32. Take the two small jumpers off ENA and ENB. Switch the battery off before plugging in USB.

**When it is switched on, all four servos go to 90 degrees.** Fit the servo horns in that position: arm facing forward and straight up, jaws half open. The collision check depends on this.

## 2. Put the website on Vercel

1. Create a GitHub repository and upload everything in this folder, with `index.html` at the top level.
2. On vercel.com choose **Add New > Project**, import the repository, leave **Framework Preset** as **Other** and click **Deploy**. There is nothing to set.
3. Later changes on GitHub update the site by themselves.

## 3. First run

1. Put the rover on a box so the wheels are off the floor, and switch it on.
2. Open your Vercel address in **Chrome** on an Android phone, tablet or a computer. Safari, iPhones and iPads have no Bluetooth for websites.
3. Tap **Connect rover** and pick **Saarthi**. Don't pair it in the phone's Bluetooth settings.
4. Hold each direction. If one side runs backwards, change `LEFT_INVERT` or `RIGHT_INVERT` at the top of the sketch.
5. Move each servo slider a little at a time.
6. On the floor, open **Settings** and use **Drive 2 seconds** and **Turn left once** to measure your rover. Distances are timed, so they are approximate.

## What you can say

| Say | It does |
| --- | --- |
| "base left", "shoulder up", "elbow down", "gripper open" | moves that servo by 25 degrees, or opens or closes the gripper |
| "elbow 60", "base left 40 degrees", "shoulder up a little" | moves it to, or by, that much |
| "arm up", "pick it up", "put it down", "arm home", "carry", "wave" | moves the whole arm |
| "save position", "play my moves" | records arm positions and plays them back |
| "go forward", "go back 50 cm", "turn right 45 degrees", "keep going forward" | drives |
| "go forward 30 cm then pick it up" | one after the other |
| "faster", "speed 50" | changes the driving speed |
| "stop" | stops the wheels and the arm |

Many Hindi words work too, such as "aage chalo", "haath upar" and "ruko". Choose Hindi in **Settings** to have it listen in Hindi. Listening needs the internet; the buttons and sliders do not.

"Pick it up" reaches the floor about 5 cm in front of the bumper. How far voice closes the gripper is in **Settings**.

## Safety built in

- The arm stops before it hits the rover's deck, wheels, boards or the floor. This was worked out from the 3D model, so test it slowly on the real one.
- The rover stops if Bluetooth drops, if the page is closed or hidden, or if the page goes quiet for 1.5 seconds.

## Changing the colours

Both themes are at the top of `styles.css`. The symbols are in `img` and `js/motifs.js`.

## Tests

`npm test` checks the voice commands, the practice rover and the arm movements. `npm run dev` opens the site at http://localhost:8080. Nothing needs installing.
