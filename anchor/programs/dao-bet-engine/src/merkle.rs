use anchor_lang::prelude::*;
use sha2::{Digest, Sha256};

use crate::constants::MAX_PROOF_NODES;
use crate::error::DaoError;

/// SHA-256 leaf: voter pubkey bytes concatenated with the u64 amount in little endian.
/// Interior nodes hash the pair in ascending byte order so proofs are commutative.
pub fn leaf_hash(voter: &Pubkey, amount: u64) -> [u8; 32] {
    let mut buf = [0u8; 40];
    buf[..32].copy_from_slice(voter.as_ref());
    buf[32..].copy_from_slice(&amount.to_le_bytes());
    sha256(&buf)
}

pub fn verify_proof(root: [u8; 32], leaf: [u8; 32], proof: &[[u8; 32]]) -> Result<()> {
    require!(proof.len() <= MAX_PROOF_NODES, DaoError::InvalidProof);
    let mut computed = leaf;
    for sibling in proof {
        computed = hash_pair(computed, *sibling);
    }
    require!(computed == root, DaoError::InvalidProof);
    Ok(())
}

fn hash_pair(a: [u8; 32], b: [u8; 32]) -> [u8; 32] {
    let (left, right) = if a <= b { (a, b) } else { (b, a) };
    let mut buf = [0u8; 64];
    buf[..32].copy_from_slice(&left);
    buf[32..].copy_from_slice(&right);
    sha256(&buf)
}

fn sha256(data: &[u8]) -> [u8; 32] {
    let mut hasher = Sha256::new();
    hasher.update(data);
    hasher.finalize().into()
}
