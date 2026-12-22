// SPDX-License-Identifier: UNLICENSED
pragma solidity 0.8.30;

// Isolated qualification only. No supported public chain can deploy this build.
interface TestUSD {
    function balanceOf(address who) external view returns (uint256);
    function decimals() external view returns (uint8);
    function transfer(address to,uint256 value) external returns (bool);
    function transferFrom(address from,address to,uint256 value) external returns (bool);
}
contract DueByteSwap {
    TestUSD public immutable token;
    struct Lock {address payer; address recipient; uint256 value; bytes32 commitment; uint64 until; uint8 state;}
    mapping(bytes32=>Lock) public locks;
    bool private busy;
    event Paid(bytes32 indexed id, bytes32 proof);
    event Returned(bytes32 indexed id);
    modifier local() {
        require(block.chainid==31337 && !busy);
        busy=true;
        _;
        busy=false;
    }
    constructor(TestUSD usd) {
        require(block.chainid==31337 && usd.decimals()==6);
        token=usd;
    }
    function fund(bytes32 fill,address recipient,uint256 value,bytes32 commitment,uint64 until) external local {
        require(recipient!=address(0) && recipient!=msg.sender && recipient!=address(this));
        require(value>0 && commitment!=0 && fill!=0 && until>=block.timestamp+60 && until<=block.timestamp+1 days);
        bytes32 id=keccak256(abi.encode(msg.sender,fill));
        require(locks[id].state==0);
        locks[id]=Lock(msg.sender,recipient,value,commitment,until,1);
        uint256 beforeBalance=token.balanceOf(address(this));
        uint256 payerBalance=token.balanceOf(msg.sender);
        require(token.transferFrom(msg.sender,address(this),value));
        require(token.balanceOf(address(this))==beforeBalance+value && token.balanceOf(msg.sender)+value==payerBalance);
    }
    function sendExact(address to,uint256 value) private {
        uint256 beforeBalance=token.balanceOf(to);
        uint256 held=token.balanceOf(address(this));
        require(token.transfer(to,value));
        require(token.balanceOf(to)==beforeBalance+value && token.balanceOf(address(this))+value==held);
    }
    function claim(bytes32 id,bytes32 proof) external local {
        Lock storage c=locks[id];
        require(c.state==1 && block.timestamp<c.until && sha256(abi.encodePacked(proof))==c.commitment);
        c.state=2;
        sendExact(c.recipient,c.value);
        emit Paid(id,proof);
    }
    function refund(bytes32 id) external local {
        Lock storage c=locks[id];
        require(c.state==1 && block.timestamp>=c.until);
        c.state=3;
        sendExact(c.payer,c.value);
        emit Returned(id);
    }
}
