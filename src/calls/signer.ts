import { generatePrivateKey, signMessage, privateKeyToAccount } from 'viem/accounts';
import { verifyMessage } from 'viem';

export class Signer {
  private privateKey: `0x${string}`;
  public readonly address: `0x${string}`;
  
  constructor(privateKey: `0x${string}`) {
    this.privateKey = privateKey;
    const account = privateKeyToAccount(privateKey);
    this.address = account.address;
  }
  
  static generate(): Signer {
    const privateKey = generatePrivateKey();
    return new Signer(privateKey);
  }
  
  static fromPrivateKey(privateKey: `0x${string}`): Signer {
    return new Signer(privateKey);
  }
  
  getPrivateKey(): `0x${string}` {
    return this.privateKey;
  }
  
  async sign(message: string): Promise<string> {
    return signMessage({
      message,
      privateKey: this.privateKey
    });
  }
  
  static async verify(message: string, signature: string, address: `0x${string}`): Promise<boolean> {
    return verifyMessage({
      address,
      message,
      signature: signature as `0x${string}`
    });
  }
}
