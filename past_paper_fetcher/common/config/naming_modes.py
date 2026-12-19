# Naming styles offered when the program starts
#   "technical": 0620_w24_qp_11.pdf  (current behavior)
#   "friendly":  Oct 2024 P11 Q.pdf  (same style as down.py)
NAMING_MODES = {
    "1": "technical",
    "2": "friendly",
}
DEFAULT_NAMING = "technical"

MONTH_NAMES = {"m": "Mar", "s": "Jun", "w": "Oct"}
KIND_NAMES = {
    "qp": "Q",
    "ms": "MS",
    "er": "ER",
    "in": "IN",
    "in1": "IN",
    "in2": "IN",
    "i2": "IN2",
}
# Kinds accepted in technical filenames (listing/parse/naming)
KIND_PATTERN = r"qp|ms|er|in|i2|in1|in2"
