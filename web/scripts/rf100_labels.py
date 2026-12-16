"""Source-ID correction for poker-cards-cxcvz at LibreYOLO revision 34c99d7."""

RF100_CODES = (
    "Th", "Ts", "Tc", "2d", "2h", "2s", "2c", "3d", "3h", "3s", "3c",
    "4d", "4h", "4s", "4c", "5d", "5h", "5s", "5c", "Jh", "Td",
) + tuple(rank + suit for rank in "6789AJKQ" for suit in "dhsc")


def corrected_truth(annotation):
    cards = []
    for line in annotation.read_text().splitlines():
        source_id, x, y, width, height = line.split()
        source_id = int(source_id)
        if not 0 <= source_id < len(RF100_CODES):
            raise ValueError(f"Unexpected RF100 source ID {source_id} in {annotation}")
        cards.append((RF100_CODES[source_id], list(map(float, (x, y, width, height)))))
    return cards
