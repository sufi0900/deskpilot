import unittest
from agent.receipt_links import readable_receipt


class ReceiptTest(unittest.TestCase):
    def test_search_title_and_link_are_clean_and_stable(self):
        address='https://www.google.com/search?q=another+query&tbm=isch&sca_esv=opaque&sxsrf='+('a'*650)
        text=readable_receipt('I checked ['+address+']('+address+').')
        self.assertEqual(text,'I checked [Google](https://www.google.com/search?q=another+query&tbm=isch).')
        self.assertEqual(readable_receipt(text),text)

    def test_gate_and_signed_destinations_do_not_expose_tokens(self):
        for url in ['https://www.google.com/sorry/index?continue=opaque','https://result.test/file?X-Amz-Signature=opaque']:
            self.assertNotIn('opaque',readable_receipt('Open ['+url+']('+url+')'))

    def test_ordinary_result_keeps_title_and_destination(self):
        text='[Research paper (PDF)](https://source.test/article?id=42)'
        self.assertEqual(readable_receipt(text),text)
        self.assertEqual(readable_receipt('[Article](https://source.test/Wave_(physics))'),'[Article](https://source.test/Wave_%28physics%29)')
