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
3. This replaces the older Wi-Fi firmware. The wiring has changed, so check it against this table.

| ESP32 pin | Goes to |
| --- | --- |
| GPIO 27, 13, 14 | L298N ENA, IN1, IN2 (left wheels on OUT1, OUT2) |
| GPIO 23, 26, 4 | L298N ENB, IN3, IN4 (right wheels on OUT3, OUT4) |
| GPIO 12, 33, 25, 15 | Servo signal wires: base, shoulder, elbow, gripper |
| VIN | L298N 5V |
| GND | Every ground joined together |

The servos plug straight into the ESP32 pins; no PCA9685 board is used. They get 6 V on their red wires from a buck converter of at least 3 A, never from the ESP32. Take the two small jumpers off ENA and ENB. Switch the battery off before plugging in USB.

**Every time it is switched on, each servo goes to its own default position.** This first move is quick, so keep clear, and tap **Default position** before switching off. The defaults are 90 until you change them. Fit the servo horns in that position: arm facing forward and straight up, jaws half open. The collision check depends on this.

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
| "arm up", "pick it up", "put it down", "carry", "wave" | moves the whole arm |
| "default" | stops the wheels and moves every servo to its default position |
| "save as default" | makes the arm's position now the default |
| "position 90 60 80 90" | moves base, shoulder, elbow and gripper together |
| "save position", "play my moves" | records arm positions and plays them back |
| "go forward", "go back 50 cm", "turn right 45 degrees", "keep going forward" | drives |
| "go forward 30 cm then pick it up" | one after the other |
| "faster", "speed 50" | changes the driving speed |
| "stop" | stops the wheels and the arm |

Many Hindi words work too, such as "aage chalo", "haath upar" and "ruko". Choose Hindi in **Settings** to have it listen in Hindi. Listening needs the internet; the buttons and sliders do not.

"Pick it up" reaches the floor about 5 cm in front of the bumper. How far the gripper opens and closes is in **Settings**.

To change what the voice commands do, tap **Adjust commands** in voice mode. You can set how far each step moves, how long "go forward" lasts, and swap the two directions of a servo. Or say "set gripper open to 70", "save this as gripper close", "set step to 15" or "swap base".

## Default position and danger zones

Connect the rover and tap **Arm setup** in remote mode. Move a servo with its slider, then tap the button under **Safe from**, **Default** or **Safe to** to use that angle, or type one. **Try default** moves the arm there without saving. **Save to rover** keeps everything. Outside the safe range is the servo's danger zone, and the rover won't go there from a slider, a button or a voice command. The two ends can be in either order. To widen a range, type the new angle and save, then try it. Pick up and Put down need shoulder 0 and elbow 18, so a smaller range stops them above the floor. The rover keeps these when it is switched off. The strip under each slider is red where that servo would leave its safe range or make the arm hit the rover or the floor, and it changes as the other servos move.

## Your own commands

Tap **Add or change** under **My commands**. Type the words you want to say, then what the rover should do, such as "base left then elbow 60 then default". **Add the arm's position now** fills in where the arm is. Say or type your words in voice mode, or tap their button in either mode. Commands are kept in that browser on that device. "Stop", "default" and the mode words can't be replaced.

## Safety built in

- The arm stops before it hits the rover's deck, wheels, boards or the floor. This was worked out from the 3D model, so test it slowly on the real one.
- It also keeps 8 mm clear of the rover itself. This only works if every servo horn was fitted at 90 degrees.
- **Be careful with the shoulder and elbow.** If the shoulder is bent, bending the elbow too can hit the chassis. Keep the elbow near 90 while the shoulder is below 45 or above 135, and don't take the shoulder past 165. To get clear, move the shoulder towards 90 first, or use **Default**.
- The rover stops if Bluetooth drops, if the page is closed or hidden, or if the page goes quiet for 1.5 seconds.

## Changing the colours

Both themes are at the top of `styles.css`. The symbols are in `img` and `js/motifs.js`.

## Tests

`npm test` checks the voice commands, the practice rover and the arm movements. `npm run dev` opens the site at http://localhost:8080. Nothing needs installing.
