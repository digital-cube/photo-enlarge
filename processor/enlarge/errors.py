class EnlargeError(Exception):
    """Greška koju korisnik može da razume; `code` je deo ugovora sa web servisom."""

    def __init__(self, code: str, message: str):
        super().__init__(message)
        self.code = code
