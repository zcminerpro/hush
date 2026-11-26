# Make Ethereum personal_sign test signatures with an independent library (cryptography).
import json, hashlib, sys
from cryptography.hazmat.primitives.asymmetric import ec, utils
from cryptography.hazmat.primitives import hashes
msgs = json.loads(sys.argv[1]); hashes_in = json.loads(sys.argv[2])
out=[]
for i,(m,h) in enumerate(zip(msgs,hashes_in)):
    k = ec.derive_private_key(1000+i*7919, ec.SECP256K1())
    der = k.sign(bytes.fromhex(h), ec.ECDSA(utils.Prehashed(hashes.SHA256())))
    r,s = utils.decode_dss_signature(der)
    n=0xfffffffffffffffffffffffffffffffebaaedce6af48a03bbfd25e8cd0364141
    pub=k.public_key().public_numbers()
    out.append({"priv":1000+i*7919,"r":str(r),"s":str(s),"pubx":hex(pub.x),"puby":hex(pub.y)})
print(json.dumps(out))
