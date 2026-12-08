use anchor_lang::prelude::*;
use anchor_lang::system_program;

use crate::constants::VAULT_SEED;

/// Transfers `amount` lamports from a signer `from` account to `recipient`.
pub fn transfer_sol<'info>(
    from: &AccountInfo<'info>,
    recipient: &AccountInfo<'info>,
    system_program: &Program<'info, System>,
    amount: u64,
) -> Result<()> {
    if amount == 0 {
        return Ok(());
    }
    system_program::transfer(
        CpiContext::new(
            system_program.key(),
            system_program::Transfer {
                from: from.clone(),
                to: recipient.clone(),
            },
        ),
        amount,
    )
}

/// Transfers `amount` lamports from an asset's PDA vault to `recipient`.
pub fn transfer_from_vault<'info>(
    vault: &SystemAccount<'info>,
    recipient: &AccountInfo<'info>,
    system_program: &Program<'info, System>,
    asset_key: &Pubkey,
    vault_bump: u8,
    amount: u64,
) -> Result<()> {
    if amount == 0 {
        return Ok(());
    }
    let bump_seed = [vault_bump];
    let signer_seeds: &[&[&[u8]]] = &[&[VAULT_SEED, asset_key.as_ref(), &bump_seed]];
    system_program::transfer(
        CpiContext::new_with_signer(
            system_program.key(),
            system_program::Transfer {
                from: vault.to_account_info(),
                to: recipient.clone(),
            },
            signer_seeds,
        ),
        amount,
    )
}
