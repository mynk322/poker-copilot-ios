"""Train River's original small card detector using generated tables and optional RF100 photos."""

import argparse
import math
import random
from pathlib import Path

import cv2
import numpy as np
import torch
from torch import nn
from torch.nn import functional as F

RANKS = "AKQJT98765432"
SUITS = "shcd"
SIZE = 384
STRIDE = 8
GRID = SIZE // STRIDE


def conv(in_channels, out_channels, stride=1):
    return nn.Sequential(
        nn.Conv2d(in_channels, out_channels, 3, stride, 1, bias=False),
        nn.BatchNorm2d(out_channels),
        nn.ReLU(),
    )


class Detector(nn.Module):
    def __init__(self):
        super().__init__()
        self.shallow = nn.Sequential(conv(3, 12, 2), conv(12, 20, 2), conv(20, 32, 2))
        self.deep = nn.Sequential(conv(32, 44, 2), conv(44, 44), conv(44, 44))
        self.head = nn.Sequential(conv(76, 48), conv(48, 48), nn.Conv2d(48, 22, 1))
        self.head[-1].bias.data[0] = -3

    def forward(self, pixels):
        local = self.shallow((pixels - 0.5) * 2)
        context = F.interpolate(self.deep(local), scale_factor=2, mode="nearest")
        return self.head(torch.cat([local, context], dim=1))


def suit_mark(canvas, x, y, size, suit, color):
    x, y, size = int(x), int(y), max(3, int(size))
    r = max(1, size // 4)
    half = size // 2
    if suit in "hs":
        sign = 1 if suit == "h" else -1
        for dx in [-r, r]:
            cv2.circle(canvas, (x + dx, y - sign * (r // 2)), r, color, -1, cv2.LINE_AA)
        cv2.fillConvexPoly(canvas, np.array([
            [x - half, y - sign * (r // 2)], [x + half, y - sign * (r // 2)], [x, y + sign * half],
        ]), color, cv2.LINE_AA)
        if suit == "s":
            cv2.line(canvas, (x, y), (x, y + half), color, max(1, r // 2), cv2.LINE_AA)
    elif suit == "c":
        for dx, dy in [(0, -r), (-r, r // 2), (r, r // 2)]:
            cv2.circle(canvas, (x + dx, y + dy), r, color, -1, cv2.LINE_AA)
        cv2.line(canvas, (x, y), (x, y + half), color, max(1, r // 2), cv2.LINE_AA)
    else:
        cv2.fillConvexPoly(canvas, np.array([[x, y-half], [x+half, y], [x, y+half], [x-half, y]]), color, cv2.LINE_AA)


def draw_card(rank, suit, rng, compact=False):
    w, h = 80, rng.randint(103, 135)
    paper = rng.randint(176, 255)
    color = tuple(rng.randint(7, 55) for _ in range(3))
    if suit in "hd":
        color = (rng.randint(125, 241), rng.randint(0, 65), rng.randint(0, 60))
    if suit == "d" and rng.random() < .19:
        color = (22, 72, 185)
    if suit == "c" and rng.random() < .19:
        color = (17, 134, 43)
    img = np.full((h, w, 3), paper, dtype=np.uint8)
    cv2.rectangle(img, (0, 0), (w-1, h-1), (paper-30,) * 3, 1)
    font = rng.choice([0, 1, 2, 3, 4, 5, 0, 0, 2])
    text = "10" if rank == "T" and rng.random() < .91 else rank
    large = compact or rng.random() < .35
    scale = rng.uniform(1.05, 1.6) if large else rng.uniform(.65, 1.12)
    thick = rng.randint(2, 4)
    (tw, th), _ = cv2.getTextSize(text, font, scale, thick)
    x, y = rng.randint(4, 10), rng.randint(4, 11)
    cv2.putText(img, text, (x, y + th), font, scale, color, thick, cv2.LINE_AA)
    suit_mark(img, x + tw // 2, y + th + 12, rng.randint(12, 20), suit, color)
    if text in "JQK" and rng.random() < .73:
        for _ in range(14):
            a, b = rng.randint(20, 74), rng.randint(44, h - 18)
            cv2.rectangle(img, (a, b), (a+rng.randint(3, 18), b+rng.randint(3, 21)),
                          rng.choice([color, (195, 119, 46), (15, 35, 113), (11, 10, 5)]), -1)
    else:
        spots = rng.choice([1, 2, 5]) if rank in "AKQJ" else (10 if rank == "T" else int(rank))
        suit_mark(img, w // 2, (h + 28) // 2, rng.randint(24, 38), suit, color)
        if not large and spots > 1:
            for a, b in [(23, 17), (57, 17), (23, 42), (57, 42), (23, 66),
                         (57, 66), (23, 91), (57, 91), (38, 36), (38, 79)][:spots]:
                suit_mark(img, a, b, 13, suit, color)
    if not compact and rng.random() < .78:
        corner = img[:min(y+th+22, h//2), :min(x+tw+3, w//2)].copy()
        ch, cw = corner.shape[:2]
        img[-ch:, -cw:] = corner[::-1, ::-1]
    return img


class Samples:
    def __init__(self, seed, real=None):
        self.rng = random.Random(seed)
        self.np_rng = np.random.default_rng(seed)
        self.cards = {
            (rank, suit): [draw_card(rank, suit, self.rng) for _ in range(96)]
            for rank in RANKS for suit in SUITS
        }
        self.real = []
        if real:
            names = [
                f"{rank}{suit}" for rank in "T23456789AJKQ" for suit in "dhsc"
            ]
            names.insert(20, None)
            for label in (real / "labels").glob("*.txt"):
                image = real / "images" / f"{label.stem}.jpg"
                if not image.is_file():
                    continue
                rgb = cv2.imread(str(image))
                if rgb is None:
                    continue
                rgb = cv2.resize(rgb[:, :, ::-1], (SIZE, SIZE))
                boxes = []
                for row in label.read_text().splitlines():
                    k, x, y, w, h = map(float, row.split())
                    code = names[int(k)] if int(k) < len(names) else None
                    if code:
                        boxes.append((x*SIZE, y*SIZE, w*SIZE, h*SIZE, code[0], code[1]))
                self.real.append((rgb, boxes))
            print(f"Loaded {len(self.real)} separately licensed RF100 images.", flush=True)

    def scene(self):
        rng = self.rng
        if self.real and rng.random() < .35:
            im, boxes = rng.choice(self.real)
            scale = rng.uniform(.32, 1)
            edge = int(scale * SIZE)
            x, y = rng.randrange(SIZE-edge+1), rng.randrange(SIZE-edge+1)
            scaled = cv2.resize(im, (edge, edge), interpolation=cv2.INTER_AREA)
            background = np.full_like(im, tuple(int(i) for i in im[0, 0]))
            background[y:y+edge, x:x+edge] = scaled
            return background, [(x + a*scale, y + b*scale, w*scale, h*scale, r, s)
                                for a, b, w, h, r, s in boxes]
        color = tuple(rng.randint(0, 132) for _ in range(3))
        im = np.full((SIZE, SIZE, 3), color, dtype=np.uint8)
        for _ in range(rng.randint(0, 24)):
            x, y = rng.randrange(SIZE), rng.randrange(SIZE)
            shade = tuple(rng.randint(0, 255) for _ in range(3))
            if rng.random() < .45:
                cv2.rectangle(im, (x,y), (x+rng.randint(5,98), y+rng.randint(4,48)), shade, -1)
            elif rng.random() < .45:
                cv2.circle(im, (x,y), rng.randint(2,38), shade, -1, cv2.LINE_AA)
            else:
                cv2.putText(im, str(rng.randrange(10000)), (x,y), rng.randrange(6), rng.uniform(.25,.85), shade, 1)
        boxes = []
        tilted = rng.random() < .4
        for _ in range(rng.randint(0, 3)):
            n = rng.choice([1, 2, 2, 3, 4, 5])
            height = rng.uniform(18, 70) if not tilted else rng.uniform(25, 122)
            width = height * rng.uniform(.56, .79)
            left = rng.uniform(0, max(1, SIZE - width * n))
            top = rng.uniform(0, SIZE - height)
            overlap = rng.uniform(.57, 1.24)
            angle = rng.uniform(-65, 65) if tilted else rng.uniform(-3, 3)
            for i in range(n):
                rank, suit = rng.choice(RANKS), rng.choice(SUITS)
                card = rng.choice(self.cards[rank, suit])
                ch, cw = card.shape[:2]
                x, y = left + i * width * overlap, top + rng.uniform(-.07, .07)*height
                spin = math.radians(angle + (rng.uniform(-15, 15) if tilted else 0))
                cos, sin = math.cos(spin), math.sin(spin)
                halfw, halfh = width/2, height/2
                quad = np.float32([
                    (x+halfw+a*cos-b*sin, y+halfh+a*sin+b*cos)
                    for a,b in [(-halfw,-halfh),(halfw,-halfh),(halfw,halfh),(-halfw,halfh)]
                ])
                x1, y1 = np.maximum(0, np.floor(quad.min(axis=0))).astype(int)
                x2, y2 = np.minimum(SIZE, np.ceil(quad.max(axis=0))).astype(int)
                if x2-x1 < 10 or y2-y1 < 12:
                    continue
                tx = cv2.getPerspectiveTransform(
                    np.float32([(0,0),(cw-1,0),(cw-1,ch-1),(0,ch-1)]), quad - np.float32([x1,y1]),
                )
                image = cv2.warpPerspective(card, tx, (x2-x1, y2-y1), flags=cv2.INTER_LINEAR)
                mask = cv2.warpPerspective(np.full((ch,cw), 255, np.uint8), tx, (x2-x1,y2-y1)) > 120
                im[y1:y2,x1:x2][mask] = image[mask]
                boxes.append(((x1+x2)/2, (y1+y2)/2, x2-x1, y2-y1, rank, suit))
        if tilted and rng.random() < .75:
            im = cv2.convertScaleAbs(im, alpha=rng.uniform(.55, .99), beta=rng.randint(0, 22))
            if rng.random() < .6:
                im = cv2.GaussianBlur(im, (3, 3), rng.uniform(.3, 1.2))
        return im, boxes

    def batch(self, n):
        pictures = np.empty((n, SIZE, SIZE, 3), dtype=np.uint8)
        target = np.zeros((n, GRID, GRID, 7), dtype=np.float32)
        for i in range(n):
            pictures[i], boxes = self.scene()
            for x, y, w, h, rank, suit in boxes:
                col, row = int(x // STRIDE), int(y // STRIDE)
                target[i, row, col] = [
                    1, x / STRIDE - col, y / STRIDE - row, math.log(w / STRIDE),
                    math.log(h / STRIDE), RANKS.index(rank), SUITS.index(suit),
                ]
        return (torch.from_numpy(pictures).permute(0, 3, 1, 2).float().div_(255),
                torch.from_numpy(target))


def loss(logits, target):
    out = logits.permute(0, 2, 3, 1)
    obj = target[..., 0]
    mask = obj > 0
    confidence = out[..., 0].sigmoid()
    focal = (obj-confidence).square() * F.binary_cross_entropy_with_logits(out[..., 0], obj, reduction="none")
    positive = out[mask]
    truth = target[mask]
    return (
        (focal * (1 + 5 * obj)).sum() / mask.sum().clamp(min=1)
        + 3 * F.smooth_l1_loss(torch.cat((positive[:, 1:3].sigmoid(), positive[:, 3:5]), 1), truth[:, 1:5])
        + F.cross_entropy(positive[:, 5:18], truth[:, 5].long())
        + F.cross_entropy(positive[:, 18:22], truth[:, 6].long())
    )


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("output", type=Path)
    parser.add_argument("--real", type=Path, help="RF100 train directory containing images/ and labels/")
    parser.add_argument("--steps", type=int, default=2600)
    parser.add_argument("--checkpoint", type=Path)
    parser.add_argument("--batch", type=int, default=10)
    args = parser.parse_args()
    cv2.setNumThreads(1)
    torch.set_num_threads(4)
    torch.manual_seed(151)
    samples = Samples(151, args.real)
    net = Detector().to(memory_format=torch.channels_last)
    if args.checkpoint and args.checkpoint.exists():
        net.load_state_dict(torch.load(args.checkpoint, map_location="cpu"))
    optimizer = torch.optim.AdamW(net.parameters(), lr=.0015)
    for step in range(1, args.steps+1):
        pixels, target = samples.batch(args.batch)
        optimizer.zero_grad()
        error = loss(net(pixels), target)
        error.backward()
        optimizer.step()
        if step % 100 == 0 or step == args.steps:
            print(f"step {step}: {error.item():.3f}", flush=True)
            if args.checkpoint:
                torch.save(net.state_dict(), args.checkpoint)
        if step % 500 == 0 or step == args.steps:
            torch.onnx.export(net.eval(), (torch.zeros(1,3,SIZE,SIZE),), str(args.output),
                              input_names=["pixels"], output_names=["cards"], opset_version=17, dynamo=False)
            net.train()


if __name__ == "__main__":
    main()
