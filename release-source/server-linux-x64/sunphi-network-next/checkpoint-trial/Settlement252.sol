// SPDX-License-Identifier: UNLICENSED
pragma solidity 0.8.30;
interface Asset252 {
    function decimals() external view returns(uint8);
    function balanceOf(address) external view returns(uint256);
    function allowance(address,address) external view returns(uint256);
}
// Qualification chain only. Each terminal state has a permanent, independently provable storage slot.
contract Settlement252 {
    mapping(bytes32=>uint256) public outcome; // slot zero: 1 funded, 2 paid, 3 returned, 4 never funded
    Asset252 public immutable token;
    bytes32 immutable code;
    bool private busy;
    event Result(bytes32 indexed id,uint256 state);
    struct Fill {bytes32 ticket; address payer; address recipient; uint256 value; bytes32 commitment; uint64 until;}
    constructor(Asset252 asset,uint8 scale) {
        require(block.chainid==31337 && (scale==6||scale==18) && asset.decimals()==scale);
        token=asset;code=address(asset).codehash;
    }
    function key(Fill calldata f) public pure returns(bytes32){return keccak256(abi.encode(f));}
    modifier guarded(){require(!busy && block.chainid==31337);busy=true;_;busy=false;}
    function move(address from,address to,uint256 v,bytes memory callData) private {
        require(address(token).codehash==code);
        uint256 a=token.balanceOf(from);uint256 b=token.balanceOf(to);
        (bool ok,bytes memory data)=address(token).call(callData);
        require(ok && (data.length==0 || (data.length==32 && abi.decode(data,(bool)))));
        require(token.balanceOf(from)==a-v && token.balanceOf(to)==b+v);
    }
    function fund(Fill calldata f) external guarded {
        bytes32 id=key(f);
        require(msg.sender==f.payer && f.recipient!=address(0) && f.recipient!=f.payer && f.recipient!=address(this));
        require(f.ticket!=0 && f.commitment!=0 && f.value>0 && outcome[id]==0 && block.timestamp+60<f.until);
        require(token.allowance(msg.sender,address(this))==f.value);
        outcome[id]=1;
        move(msg.sender,address(this),f.value,abi.encodeWithSignature("transferFrom(address,address,uint256)",msg.sender,address(this),f.value));
        emit Result(id,1);
    }
    function claim(Fill calldata f,bytes32 secret) external guarded {
        bytes32 id=key(f);
        require(outcome[id]==1 && block.timestamp<f.until && sha256(abi.encodePacked(secret))==f.commitment);
        outcome[id]=2;
        move(address(this),f.recipient,f.value,abi.encodeWithSignature("transfer(address,uint256)",f.recipient,f.value));
        emit Result(id,2);
    }
    function expire(Fill calldata f) external guarded {
        bytes32 id=key(f);uint256 prior=outcome[id];
        require(block.timestamp>=f.until && prior<=1);
        outcome[id]=prior==0?4:3;
        if(prior==1)move(address(this),f.payer,f.value,abi.encodeWithSignature("transfer(address,uint256)",f.payer,f.value));
        emit Result(id,outcome[id]);
    }
}
