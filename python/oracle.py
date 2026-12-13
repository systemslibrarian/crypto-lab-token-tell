"""Home-practice entry point for the Token Tell Challenge."""

from labkit.game import TokenGame

def create_game(bit=None, index=None):
    return TokenGame(bit=bit, index=index)
