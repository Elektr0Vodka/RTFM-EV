"""Tests for the canonical channel-finder wordlist normalizer."""

from app.wordlist_normalize import name_as_written, normalize_word, normalize_wordlist_text


class TestNormalizeWord:
    def test_lowercases(self):
        assert normalize_word("Amsterdam") == "amsterdam"

    def test_strips_spaces_and_apostrophes(self):
        assert normalize_word("10 eurobiljet") == "10eurobiljet"
        assert normalize_word("auto's") == "autos"
        assert normalize_word("100+'er") == "100er"

    def test_keeps_digits_and_single_hyphens(self):
        assert normalize_word("06-dealer") == "06-dealer"
        assert normalize_word("010") == "010"

    def test_collapses_double_hyphens_and_trims_edges(self):
        assert normalize_word("-foo--bar-") == "foo-bar"

    def test_drops_empty_after_stripping(self):
        assert normalize_word("###") is None
        assert normalize_word("   ") is None

    def test_drops_over_30_chars(self):
        assert normalize_word("a" * 31) is None
        assert normalize_word("a" * 30) == "a" * 30


class TestNameAsWritten:
    def test_keeps_capitals_spaces_and_symbols(self):
        for name in ("Test", "Den Haag", "zuid-Holland", "R&D", "Zürich", "a--b"):
            assert name_as_written(name) == name

    def test_drops_one_leading_hash_and_outer_space(self):
        assert name_as_written("  #Den Haag ") == "Den Haag"

    def test_the_name_field_holds_32_bytes_with_the_hash(self):
        assert name_as_written("A" * 31) == "A" * 31
        assert name_as_written("A" * 32) is None
        assert name_as_written("é" * 15) == "é" * 15
        assert name_as_written("é" * 16) is None

    def test_drops_what_is_no_name(self):
        for raw in ("", "   ", "###", "--", "a\tb", "a\x00b"):
            assert name_as_written(raw) is None


class TestNormalizeWordlistText:
    def test_dedupes_case_insensitively_preserving_order(self):
        assert normalize_wordlist_text("Amsterdam\nauto's\nAUTOS\namsterdam") == [
            "amsterdam",
            "autos",
        ]

    def test_drops_blank_and_invalid_lines(self):
        assert normalize_wordlist_text("ok\n\n###\nfine") == ["ok", "fine"]

    def test_handles_crlf(self):
        assert normalize_wordlist_text("a\r\nb\r\n") == ["a", "b"]
