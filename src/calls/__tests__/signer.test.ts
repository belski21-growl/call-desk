import { describe, it, expect } from 'vitest';
import { Signer } from '../signer.js';

describe('Signer', () => {
  it('generates a new keypair', () => {
    const signer = Signer.generate();
    
    expect(signer.address).toMatch(/^0x[a-fA-F0-9]{40}$/);
    expect(signer.getPrivateKey()).toMatch(/^0x[a-fA-F0-9]{64}$/);
  });
  
  it('creates signer from private key', () => {
    const signer1 = Signer.generate();
    const privateKey = signer1.getPrivateKey();
    
    const signer2 = Signer.fromPrivateKey(privateKey);
    
    expect(signer2.address).toBe(signer1.address);
    expect(signer2.getPrivateKey()).toBe(privateKey);
  });
  
  it('signs and verifies messages', async () => {
    const signer = Signer.generate();
    const message = 'Test message for signing';
    
    const signature = await signer.sign(message);
    const isValid = await Signer.verify(message, signature, signer.address);
    
    expect(isValid).toBe(true);
    expect(signature).toMatch(/^0x[a-fA-F0-9]+$/);
  });
  
  it('rejects invalid signature', async () => {
    const signer = Signer.generate();
    const message = 'Test message';
    const signature = await signer.sign(message);
    
    const isValid = await Signer.verify('Different message', signature, signer.address);
    
    expect(isValid).toBe(false);
  });
  
  it('rejects signature from different address', async () => {
    const signer1 = Signer.generate();
    const signer2 = Signer.generate();
    const message = 'Test message';
    
    const signature = await signer1.sign(message);
    const isValid = await Signer.verify(message, signature, signer2.address);
    
    expect(isValid).toBe(false);
  });
  
  it('signatures are deterministic for same message and key', async () => {
    const signer = Signer.generate();
    const message = 'Deterministic test';
    
    const sig1 = await signer.sign(message);
    const sig2 = await signer.sign(message);
    
    expect(sig1).toBe(sig2);
  });
});
