"""Local XMLDSig acceptance checks for synthetic invoice fixtures."""

import json
import subprocess
import tempfile
import unittest
from datetime import datetime, timedelta, timezone
from pathlib import Path

from cryptography import x509
from cryptography.hazmat.primitives import hashes, serialization
from cryptography.hazmat.primitives.asymmetric import rsa
from lxml import etree
from signxml import SignatureConfiguration, XMLSigner, XMLVerifier, methods
from signxml.algorithms import CanonicalizationMethod, DigestAlgorithm, SignatureMethod
from signxml.exceptions import InvalidInput, InvalidSignature


DS = "{http://www.w3.org/2000/09/xmldsig#}"
C14N = CanonicalizationMethod.EXCLUSIVE_XML_CANONICALIZATION_1_0
SELLER = "0987654321"
BUYER = "0123456789001"
SIGNATURE_PATH = "./DSCKS/"
SIGNATURE_CONFIG = SignatureConfiguration(
    location=SIGNATURE_PATH,
    signature_methods=frozenset({SignatureMethod.RSA_SHA256}),
    digest_algorithms=frozenset({DigestAlgorithm.SHA256}),
)


def make_certificate(common_name, key, issuer=None, issuer_key=None):
    subject = x509.Name([x509.NameAttribute(x509.NameOID.COMMON_NAME, common_name)])
    is_root = issuer is None
    now = datetime.now(timezone.utc)
    signing_key = key if is_root else issuer_key
    builder = (
        x509.CertificateBuilder()
        .subject_name(subject)
        .issuer_name(subject if is_root else issuer.subject)
        .public_key(key.public_key())
        .serial_number(x509.random_serial_number())
        .not_valid_before(now - timedelta(minutes=1))
        .not_valid_after(now + timedelta(hours=1))
        .add_extension(x509.BasicConstraints(ca=is_root, path_length=0 if is_root else None), True)
        .add_extension(x509.SubjectKeyIdentifier.from_public_key(key.public_key()), False)
        .add_extension(x509.AuthorityKeyIdentifier.from_issuer_public_key(signing_key.public_key()), False)
        .add_extension(x509.KeyUsage(
            digital_signature=not is_root, content_commitment=False, key_encipherment=False,
            data_encipherment=False, key_agreement=False, key_cert_sign=is_root,
            crl_sign=is_root, encipher_only=False, decipher_only=False,
        ), True)
    )
    if not is_root:
        builder = builder.add_extension(
            x509.ExtendedKeyUsage([x509.oid.ExtendedKeyUsageOID.CLIENT_AUTH]), False,
        ).add_extension(x509.SubjectAlternativeName([x509.DNSName("fixture.invalid")]), False)
    return builder.sign(signing_key, hashes.SHA256())


def invoice_fixture(series, buyer):
    buyer_node = f"<NMua><MST>{buyer}</MST></NMua>" if buyer else ""
    return etree.fromstring(f"""
<HDon><DLHDon Id="synthetic-invoice"><TTChung><KHMSHDon>1</KHMSHDon>
<KHHDon>{series}</KHHDon><SHDon>00000123</SHDon><NLap>2026-11-25</NLap></TTChung>
<NDHDon><NBan><MST>{SELLER}</MST><Ten>Hóa đơn giả lập</Ten></NBan>
{buyer_node}<DSHHDVu/><TToan/></NDHDon></DLHDon><DSCKS/></HDon>
""".encode())


def verify_fixture(xml_bytes, root_cert):
    parser = etree.XMLParser(resolve_entities=False, load_dtd=False, no_network=True)
    tree = etree.fromstring(xml_bytes, parser)
    invoices = tree.findall("./DLHDon")
    signatures = list(tree.iter(DS + "Signature"))
    if tree.getroottree().docinfo.doctype or tree.tag != "HDon" or len(invoices) != 1 or len(signatures) != 1:
        raise ValueError("unexpected invoice or signature structure")
    invoice = invoices[0]
    signature = signatures[0]
    if signature is not tree.find(SIGNATURE_PATH + DS + "Signature"):
        raise ValueError("unexpected signature location")
    invoice_id = invoice.get("Id")
    matching_ids = [
        node for node in tree.iter() for name, value in node.attrib.items()
        if etree.QName(name).localname.lower() == "id" and value == invoice_id
    ]
    references = signature.findall(f"./{DS}SignedInfo/{DS}Reference")
    if not invoice_id or matching_ids != [invoice] or len(references) != 1:
        raise ValueError("ambiguous invoice reference")
    reference = references[0]
    transforms = reference.findall(f"./{DS}Transforms/{DS}Transform")
    canonicalization = signature.find(f"./{DS}SignedInfo/{DS}CanonicalizationMethod")
    if (
        reference.get("URI") != "#" + invoice_id
        or [transform.get("Algorithm") for transform in transforms] != [C14N.value]
        or canonicalization is None or canonicalization.get("Algorithm") != C14N.value
    ):
        raise ValueError("unsupported invoice reference or transform")
    verified = XMLVerifier().verify(
        xml_bytes, parser=parser, ca_pem_file=str(root_cert), id_attribute="Id",
        expect_config=SIGNATURE_CONFIG,
    ).signed_xml
    if verified.tag != "DLHDon" or verified.get("Id") != invoice_id:
        raise ValueError("unexpected verified invoice")
    return verified


def parse_worker_invoice(xml_bytes, mst):
    result = subprocess.run(
        ["node", "--experimental-transform-types", "--input-type=module", "-e",
         "import { readFileSync } from 'node:fs';"
         "import { deriveInvoice } from './validator.mjs';"
         "console.log(JSON.stringify(deriveInvoice(readFileSync(0), process.argv[1])));", mst],
        cwd=Path(__file__).parent, input=xml_bytes, capture_output=True, check=True,
    )
    return json.loads(result.stdout)


class SignatureFixtureTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        work = Path(cls.enterClassContext(tempfile.TemporaryDirectory()))
        root_key = rsa.generate_private_key(public_exponent=65537, key_size=2048)
        root = make_certificate("Synthetic XML fixture root", root_key)
        cls.root_path = work / "root.pem"
        cls.root_path.write_bytes(root.public_bytes(serialization.Encoding.PEM))
        cls.signer_key = rsa.generate_private_key(public_exponent=65537, key_size=2048)
        cls.signer = make_certificate("Synthetic XML fixture signer", cls.signer_key, root, root_key)
        other_key = rsa.generate_private_key(public_exponent=65537, key_size=2048)
        other_root = make_certificate("Unrelated XML fixture root", other_key)
        cls.other_root_path = work / "other-root.pem"
        cls.other_root_path.write_bytes(other_root.public_bytes(serialization.Encoding.PEM))

    def signed(self, series="C26TAA", buyer="0123456789"):
        tree = invoice_fixture(series, buyer)
        signature = XMLSigner(method=methods.detached, c14n_algorithm=C14N).sign(
            tree, key=self.signer_key, cert=[self.signer], reference_uri="#synthetic-invoice",
            id_attribute="Id",
        )
        tree.find("DSCKS").append(signature)
        return etree.tostring(tree)

    def test_signed_purchase_and_machine_receipt(self):
        cases = [
            ("C26TAA", "0123456789", "0123456789", "purchase", "hddt"),
            ("C26TAA", "0123456789-001", BUYER, "purchase", "hddt"),
            ("C26MAA", "", SELLER, "sold", "mtt"),
        ]
        for series, buyer, mst, kind, form in cases:
            with self.subTest(series=series, buyer=buyer):
                data = self.signed(series, buyer)
                signed = verify_fixture(data, self.root_path)
                worker = parse_worker_invoice(data, mst)
                self.assertEqual(worker["shdon"], signed.findtext("./TTChung/SHDon"))
                self.assertEqual(worker["khhdon"], signed.findtext("./TTChung/KHHDon"))
                self.assertEqual((worker["kind"], worker["form"]), (kind, form))
                self.assertEqual(worker["nbmst"], SELLER)
                self.assertEqual(worker["nmmst"], buyer.replace("-", ""))

    def test_changed_invoice_breaks_digest(self):
        data = self.signed().replace(b"00000123", b"00000124")
        with self.assertRaises(InvalidSignature):
            verify_fixture(data, self.root_path)

    def test_changed_signature_value_is_rejected(self):
        tree = etree.fromstring(self.signed())
        value = tree.find(f"{SIGNATURE_PATH}{DS}Signature/{DS}SignatureValue")
        value.text = ("B" if value.text.startswith("A") else "A") + value.text[1:]
        with self.assertRaises(InvalidSignature):
            verify_fixture(etree.tostring(tree), self.root_path)

    def test_untrusted_certificate_root_is_rejected(self):
        with self.assertRaises((InvalidInput, InvalidSignature)):
            verify_fixture(self.signed(), self.other_root_path)

    def test_duplicate_id_and_invoice_wrapping_are_rejected(self):
        data = self.signed()
        for inserted in [b'<Other Id="synthetic-invoice"/>', b'<DLHDon Id="wrapper"/>']:
            with self.subTest(inserted=inserted), self.assertRaises(ValueError):
                verify_fixture(data.replace(b"<DSCKS>", inserted + b"<DSCKS>"), self.root_path)

    def test_external_and_wrong_node_references_are_rejected(self):
        data = self.signed()
        for uri in [b"https://fixture.invalid/invoice", b"#other-node", b""]:
            with self.subTest(uri=uri), self.assertRaises(ValueError):
                verify_fixture(data.replace(b"#synthetic-invoice", uri), self.root_path)

    def test_doctype_is_rejected(self):
        with self.assertRaises(ValueError):
            verify_fixture(b"<!DOCTYPE HDon>" + self.signed(), self.root_path)


if __name__ == "__main__":
    unittest.main(verbosity=2)
